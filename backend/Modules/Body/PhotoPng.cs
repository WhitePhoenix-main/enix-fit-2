using System.Buffers.Binary;
using System.IO.Compression;
using System.IO.Hashing;

namespace EnixFit.Body;

// RGB24, top row first. There is no input file decoder or metadata channel on the server.
internal static class PhotoPng
{
    public static byte[] Encode(PhotoUpload photo)
    {
        if (!photo.IsValid()) throw new BodyFault(400, "invalid_request");
        using var output = new MemoryStream(photo.Rgb.Length + 8192);
        output.Write([137, 80, 78, 71, 13, 10, 26, 10]);
        var header = Start(output, "IHDR"u8);
        WriteNumber(output, (uint)photo.Width);
        WriteNumber(output, (uint)photo.Height);
        output.Write([8, 2, 0, 0, 0]); // 8 bits per channel, truecolor, no interlacing
        End(output, header);

        var data = Start(output, "IDAT"u8);
        using (var zlib = new ZLibStream(output, CompressionLevel.Fastest, leaveOpen: true))
        {
            var stride = photo.Width * 3;
            for (var y = 0; y < photo.Height; y++)
            {
                zlib.WriteByte(0); // PNG filter None
                zlib.Write(photo.Rgb, y * stride, stride);
            }
        }
        End(output, data);
        var end = Start(output, "IEND"u8);
        End(output, end);
        return output.ToArray();
    }

    private static void WriteNumber(Stream output, uint value)
    {
        Span<byte> bytes = stackalloc byte[4];
        BinaryPrimitives.WriteUInt32BigEndian(bytes, value);
        output.Write(bytes);
    }

    private static int Start(MemoryStream output, ReadOnlySpan<byte> type)
    {
        var offset = (int)output.Position;
        WriteNumber(output, 0);
        output.Write(type);
        return offset;
    }

    private static void End(MemoryStream output, int offset)
    {
        // Length counts only the payload. CRC covers the type and payload, both in wire order.
        var chunk = output.GetBuffer().AsSpan(offset, (int)output.Position - offset);
        BinaryPrimitives.WriteInt32BigEndian(chunk, chunk.Length - 8);
        WriteNumber(output, Crc32.HashToUInt32(chunk[4..]));
    }
}

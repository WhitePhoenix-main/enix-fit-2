using System.Buffers.Binary;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EnixFit.Body;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace EnixFit.Api.Tests;

internal sealed class PhotoTestObjects : IPhotoObjects
{
    public bool Enabled { get; set; } = true;
    public bool FailAfterPut { get; set; }
    public bool FailDelete { get; set; }
    public Dictionary<string, byte[]> Files { get; } = [];

    public Task PutAsync(string key, byte[] ciphertext, CancellationToken token)
    {
        Files.Add(key, ciphertext);
        if (FailAfterPut) throw new IOException("Synthetic storage timeout.");
        return Task.CompletedTask;
    }

    public Task<byte[]> GetAsync(string key, CancellationToken token) => Task.FromResult(Files[key]);

    public Task DeleteAsync(string key, CancellationToken token)
    {
        if (FailDelete) throw new IOException("Synthetic delete timeout.");
        Files.Remove(key);
        return Task.CompletedTask;
    }
}

public sealed class PhotoTests
{
    internal static PhotoUpload Squares() => new(Guid.NewGuid(), 0, new(2026, 2, 1), 2, 2,
        [255, 0, 0, 0, 255, 0, 0, 0, 255, 231, 138, 5]);

    private static uint Crc(ReadOnlySpan<byte> input)
    {
        uint crc = 0xffffffff;
        foreach (var b in input)
        {
            crc ^= b;
            for (int n = 0; n < 8; n++) crc = (crc >> 1) ^ ((crc & 1) == 1 ? 0xedb88320u : 0u);
        }
        return ~crc;
    }

    internal static void VerifyPng(PhotoUpload upload, byte[] png)
    {
        Assert.Equal(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }, png[..8]);
        int offset = 8;
        byte[] Chunk(string name)
        {
            int length = BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(offset));
            Assert.Equal(name, Encoding.ASCII.GetString(png, offset + 4, 4));
            var data = png.AsSpan(offset + 8, length).ToArray();
            uint crc = Crc(png.AsSpan(offset + 4, length + 4));
            Assert.Equal(crc, BinaryPrimitives.ReadUInt32BigEndian(png.AsSpan(offset + 8 + length)));
            offset += 12 + length;
            return data;
        }
        var header = Chunk("IHDR");
        Assert.Equal(upload.Width, BinaryPrimitives.ReadInt32BigEndian(header));
        Assert.Equal(upload.Height, BinaryPrimitives.ReadInt32BigEndian(header.AsSpan(4)));
        Assert.Equal(new byte[] { 8, 2, 0, 0, 0 }, header[8..]);
        using var data = new MemoryStream(Chunk("IDAT"));
        using var zlib = new ZLibStream(data, CompressionMode.Decompress);
        var row = new byte[upload.Width * 3];
        for (int y = 0; y < upload.Height; y++)
        {
            Assert.Equal(0, zlib.ReadByte());
            zlib.ReadExactly(row);
            Assert.True(upload.Rgb.AsSpan(y * row.Length, row.Length).SequenceEqual(row));
        }
        Assert.Equal(-1, zlib.ReadByte());
        Assert.Empty(Chunk("IEND"));
        Assert.Equal(png.Length, offset);
    }

    [Theory]
    [InlineData(1, 1)]
    [InlineData(3, 5)]
    [InlineData(1280, 1280)]
    public void RgbRoundTripHasNoAncillaryDataAndFitsTheTransportLimits(int width, int height)
    {
        var upload = Squares() with
        {
            Width = width,
            Height = height,
            Rgb = RandomNumberGenerator.GetBytes(width * height * 3)
        };
        Assert.True(JsonSerializer.SerializeToUtf8Bytes(upload).Length <= 7 * 1024 * 1024);
        var png = PhotoPng.Encode(upload);
        VerifyPng(upload, png);
        Assert.True(new EphemeralDataProtectionProvider().CreateProtector("test").Protect(png).Length <= 5 * 1024 * 1024);
    }

    [Fact]
    public async Task CiphertextIsBoundToBothOwnerAndPhoto()
    {
        var token = TestContext.Current.CancellationToken;
        var objects = new PhotoTestObjects();
        var vault = new PhotoStorage(objects, new EphemeralDataProtectionProvider());
        var row = new BodyPhotoRow { OwnerId = Guid.NewGuid(), Id = Guid.NewGuid(), ObjectKey = PhotoStorage.NewKey() };
        var upload = Squares();
        await vault.SaveAsync(row, upload, token);
        VerifyPng(upload, await vault.ReadAsync(row, token));
        var owner = row.OwnerId;
        row.OwnerId = Guid.NewGuid();
        var other = await Assert.ThrowsAsync<BodyFault>(() => vault.ReadAsync(row, token));
        Assert.Equal(503, other.Status);
        row.OwnerId = owner;
        var id = row.Id;
        row.Id = Guid.NewGuid();
        await Assert.ThrowsAsync<BodyFault>(() => vault.ReadAsync(row, token));
        row.Id = id;
        objects.Files[row.ObjectKey][^1] ^= 1;
        await Assert.ThrowsAsync<BodyFault>(() => vault.ReadAsync(row, token));
        await Assert.ThrowsAsync<BodyFault>(() => vault.RemoveAsync("unrelated-object", token));
        Assert.Single(objects.Files);
    }

    [Theory]
    [InlineData("https://s3.example.invalid", false, true)]
    [InlineData("http://s3.example.invalid", true, false)]
    [InlineData("http://127.0.0.1:55904", true, true)]
    [InlineData("http://127.0.0.1:55904", false, false)]
    [InlineData("https://s3.example.invalid/private", false, false)]
    [InlineData("https://user@s3.example.invalid", false, false)]
    [InlineData("https://s3.example.invalid?auth=fake", true, false)]
    [InlineData("file:///root", true, false)]
    [InlineData("", true, false)]
    public void OnlyAnExplicitOriginIsAllowed(string endpoint, bool development, bool valid) =>
        Assert.Equal(valid, PhotoS3.ValidEndpoint(endpoint, development, out _));

    [Fact]
    public void NoAmbientCredentialsAndNoUnboundedRequestQueue()
    {
        using var app = new HostBuilder().UseEnvironment(Environments.Development).Build();
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["BodyPhotos:Endpoint"] = "http://127.0.0.1:55904",
            ["BodyPhotos:Bucket"] = "enix-fit-test"
        }).Build();
        using var absent = new PhotoS3(config, app.Services.GetRequiredService<IHostEnvironment>());
        Assert.False(absent.Enabled);
        using var limits = new PhotoLimits();
        Assert.True(limits.TryUpload(new DefaultHttpContext().Response));
        Assert.True(limits.TryUpload(new DefaultHttpContext().Response));
        Assert.False(limits.TryUpload(new DefaultHttpContext().Response));
        for (int i = 0; i < 4; i++) Assert.True(limits.TryRead(new DefaultHttpContext().Response));
        Assert.False(limits.TryRead(new DefaultHttpContext().Response));
    }
}

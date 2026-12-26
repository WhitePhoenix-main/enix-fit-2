// Isolated browser QA only. The ephemeral certificate never enters the OS trust store.
import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import next from "next";
import { resolve } from "node:path";

if (
  process.env.ENIX_API_ORIGIN &&
  process.env.ENIX_API_ORIGIN !== "http://127.0.0.1:5080"
)
  throw Error("Use only the loopback API for this test.");
const material = execFileSync(
  "pwsh",
  [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `
$ErrorActionPreference = 'Stop'
$key=[Security.Cryptography.RSA]::Create(2048)
$request=[Security.Cryptography.X509Certificates.CertificateRequest]::new(
 "CN=127.0.0.1",$key,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
$names=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$names.AddIpAddress([Net.IPAddress]::Loopback)
$request.CertificateExtensions.Add($names.Build())
$now=[DateTimeOffset]::UtcNow
$cert=$request.CreateSelfSigned($now.AddMinutes(-1),$now.AddMinutes(15))
@{cert=$cert.ExportCertificatePem();key=$key.ExportPkcs8PrivateKeyPem()} | ConvertTo-Json -Compress
$cert.Dispose()
$key.Dispose()
`,
  ],
  { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
);
const hostname = "127.0.0.1",
  port = 35443;
const app = next({ dev: false, dir: resolve("apps/web"), hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
let firstOperation = true;
const server = createServer(JSON.parse(material.toString()), (req, res) => {
  if (
    req.headers.host !== hostname + ":" + port ||
    !req.url?.startsWith("/") ||
    req.url.startsWith("//")
  ) {
    res.writeHead(400);
    res.end();
    return;
  }
  // S01–S02 runs before the pilot. WebKit can bypass Playwright route
  // interception after a service worker takes control. A standalone pilot
  // also exercises the uploader's retry after this initial 503.
  if (
    firstOperation &&
    req.method === "POST" &&
    req.url === "/api/v1/training/operations"
  ) {
    firstOperation = false;
    req.resume();
    res.writeHead(503, { "Cache-Control": "no-store" });
    res.end();
    return;
  }
  void handle(req, res);
});
material.fill(0);
server.listen(port, hostname);

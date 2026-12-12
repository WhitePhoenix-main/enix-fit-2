using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Hosting;

namespace EnixFit.Api.Tests;

internal sealed class ApiFactory(string connection = "", string? environment = null)
    : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(environment ?? Environments.Production);
        builder.UseSetting("ConnectionStrings:Postgres", connection);
        builder.UseSetting("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    }
}

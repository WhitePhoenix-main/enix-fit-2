using EnixFit.Analytics;
using EnixFit.Api;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;
using OpenTelemetry;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

var simulation = args.Any(a => a.StartsWith("--simulate-tier", StringComparison.OrdinalIgnoreCase));
var builder = WebApplication.CreateBuilder(simulation ? [] : args);
builder.Services.AddBillingModule();
builder.Services.AddIdentityModule();
builder.Services.AddExercisesModule();
builder.Services.AddProgramsModule();
builder.Services.AddTrainingModule();
builder.Services.AddProgressionModule();
builder.Services.AddBodyModule();
builder.Services.AddSocialModule();
builder.Services.AddCoachingModule();
builder.Services.AddSingleton(new ArchiveLimit(128 * 1024 * 1024));
builder.Services.AddScoped<IAccountData, AccountData>();
if (builder.Environment.IsDevelopment()) builder.Services.AddHostedService<AccountPurgeWorker>();
builder.AddBrowserSecurity();
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi(ApiContract.Configure);

var telemetry = builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService("EnixFit.Api"))
    .WithMetrics(metrics => metrics.AddAspNetCoreInstrumentation())
    .WithTracing(tracing => tracing.AddAspNetCoreInstrumentation());
if (!simulation && !string.IsNullOrWhiteSpace(builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"]))
{
    telemetry.UseOtlpExporter();
}

await using var app = builder.Build();
if (simulation)
{
    Environment.ExitCode = await TierCommand.RunAsync(app.Services, args, app.Lifetime.ApplicationStopping);
    return;
}
if (args.Contains("--migrate", StringComparer.Ordinal))
{
    await app.Services.MigrateIdentityAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateBillingAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateExercisesAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateProgramsAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateTrainingAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateProgressionAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateBodyAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateSocialAsync(app.Lifetime.ApplicationStopping);
    await app.Services.MigrateCoachingAsync(app.Lifetime.ApplicationStopping);
    return;
}

app.UseBrowserSecurity();
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.MapHealthEndpoints();
app.MapIdentityModule();
app.MapExerciseEndpoints();
app.MapProgramEndpoints();
app.MapTrainingEndpoints();
app.MapEngineEndpoints();
app.MapAnalyticsEndpoints();
app.MapBodyEndpoints();
app.MapSocialEndpoints();
// The build-time OpenAPI tool inspects the route metadata without accepting requests.
// Trainer access and account deletion are currently approved for local testing only.
var developmentContract = app.Environment.IsDevelopment() ||
    System.Reflection.Assembly.GetEntryAssembly()?.GetName().Name == "GetDocument.Insider";
if (developmentContract) app.MapCoachingEndpoints();
app.MapAccountEndpoints(allowDeletion: developmentContract);
await app.RunAsync();

public partial class Program;

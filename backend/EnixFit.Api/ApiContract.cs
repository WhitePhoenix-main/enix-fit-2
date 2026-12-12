using System.Text.Json.Nodes;
using EnixFit.Analytics;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace EnixFit.Api;

internal static class ApiContract
{
    internal static void Configure(OpenApiOptions options)
    {
        options.AddDocumentTransformer((document, _, _) =>
        {
            document.Info.Title = "Enix Fit API";
            document.Servers = [];
            document.Components ??= new();
            document.Components.SecuritySchemes = new Dictionary<string, IOpenApiSecurityScheme>
            {
                ["Session"] = new OpenApiSecurityScheme
                {
                    Type = SecuritySchemeType.ApiKey,
                    In = ParameterLocation.Cookie,
                    Name = "__Host-enix"
                }
            };
            return Task.CompletedTask;
        });
        options.AddOperationTransformer((operation, context, _) =>
        {
            var metadata = context.Description.ActionDescriptor.EndpointMetadata;
            if (metadata.OfType<IAuthorizeData>().Any() && !metadata.OfType<IAllowAnonymous>().Any())
            {
                operation.Security = [new OpenApiSecurityRequirement
                {
                    [new OpenApiSecuritySchemeReference("Session", context.Document)] = []
                }];
            }
            if (context.Description.HttpMethod is "POST" or "PUT" or "PATCH" or "DELETE")
            {
                operation.Parameters ??= [];
                operation.Parameters.Add(new OpenApiParameter
                {
                    Name = BrowserSecurity.Header,
                    In = ParameterLocation.Header,
                    Required = true,
                    Schema = new OpenApiSchema { Type = JsonSchemaType.String }
                });
            }
            return Task.CompletedTask;
        });
        options.AddSchemaTransformer((schema, context, _) =>
        {
            if (context.JsonTypeInfo.Type == typeof(Profile) || context.JsonTypeInfo.Type == typeof(UpdateProfile))
            {
                AddChoices(schema, "locale", "ru", "en");
                AddChoices(schema, "theme", "dark", "light");
                AddChoices(schema, "unit", "kg", "lb");
            }
            if (context.JsonTypeInfo.Type == typeof(WorkoutSession))
                AddChoices(schema, "status", "active", "paused", "completed", "discarded");
            if (context.JsonTypeInfo.Type == typeof(ProgramPlan))
            {
                AddChoices(schema, "mode", "floating", "fixed");
                AddChoices(schema, "unit", "kg", "lb");
            }
            if (context.JsonTypeInfo.Type == typeof(ProgramCommand))
                AddChoices(schema, "action", "publish", "copy", "move", "skip");
            if (context.JsonTypeInfo.Type == typeof(PlanSlot))
                AddChoices(schema, "status", "pending", "started", "done", "skipped");
            if (context.JsonTypeInfo.Type == typeof(PlanGoal))
                AddChoices(schema, "kind", "warmup", "work");
            if (context.JsonTypeInfo.Type == typeof(StrengthSeries))
                AddChoices(schema, "observation", "insufficient", "changed", "steady", "decline", "varied");
            if (context.JsonTypeInfo.Type == typeof(EffortBin))
                AddChoices(schema, "scale", "rir", "rpe");
            if (context.JsonTypeInfo.Type == typeof(BestSet))
                AddChoices(schema, "metric", "weight", "reps", "estimate");
            if (context.JsonTypeInfo.Type == typeof(EngineBook))
                AddChoices(schema, "mode", "manual", "adaptive");
            if (context.JsonTypeInfo.Type == typeof(PlannerRequest))
            {
                AddChoices(schema, "goal", "strength", "hypertrophy");
                AddChoices(schema, "experience", "new", "regular", "experienced");
                AddChoices(schema, "mode", "floating", "fixed");
                AddChoices(schema, "unit", "kg", "lb");
                AddChoices(schema, "locale", "ru", "en");
            }
            if (context.JsonTypeInfo.Type == typeof(EngineCommand))
            {
                AddChoices(schema, "action", "mode", "evaluate", "accept", "reject");
                AddChoices(schema, "mode", "manual", "adaptive");
            }
            if (context.JsonTypeInfo.Type == typeof(RuleOptions))
            {
                AddChoices(schema, "strategy", "manual", "linear", "double", "percentage", "effort", "total", "custom");
                AddChoices(schema, "metric", "minReps", "minRir");
            }
            if (context.JsonTypeInfo.Type == typeof(EngineCard))
            {
                AddChoices(schema, "decision", "open", "accepted", "rejected", "expired", "applied");
                AddChoices(schema, "unit", "kg", "lb");
            }
            if (context.JsonTypeInfo.Type == typeof(EngineSource))
                AddChoices(schema, "unit", "kg", "lb");
            if (context.JsonTypeInfo.Type == typeof(EngineResult))
            {
                AddChoices(schema, "status", "manual", "unsupported", "insufficient", "hold", "suggest", "conflict");
                AddChoices(schema, "reason", "manual", "invalid", "deload", "unsupported", "mixedTargets", "noWeight",
                    "noHistory", "needTwo", "incomplete", "changed", "unit", "effortMissing", "effortLimit",
                    "effortTarget", "belowRange", "threshold", "confirm", "noGym", "equipment", "step", "increase", "addRep");
            }
            if (context.JsonTypeInfo.Type == typeof(WorkoutCommand) &&
                schema.Properties?["occurredAt"] is OpenApiSchema occurredAt)
            {
                // This field uses a custom converter that requires an explicit UTC offset.
                occurredAt.Type = JsonSchemaType.String | JsonSchemaType.Null;
                occurredAt.Format = "date-time";
                occurredAt.Description = "UTC (Z or +00:00). Omit for server time.";
            }
            var type = context.JsonTypeInfo.Type;
            if (type == typeof(WorkoutData) || type == typeof(WorkoutSet) || type == typeof(WorkoutSegment)
                || type == typeof(ProgressPeriod) || type == typeof(ActivitySession)
                || type == typeof(VolumeRow) || type == typeof(StrengthPoint)
                || type == typeof(PlanGoal) || type == typeof(PlanDay) || type == typeof(AppliedTarget)
                || type == typeof(PlannerRequest) || type == typeof(PlannerPreview)
                || type == typeof(PlannerDay) || type == typeof(PlannerPatch)
                || type == typeof(EngineCommand) || type == typeof(RuleOptions) || type == typeof(EngineCard)
                || type == typeof(EngineResult) || type == typeof(EngineSource))
            {
                // Nullable numbers otherwise inherit the web default permitting JSON strings.
                foreach (var property in schema.Properties!.Values.OfType<OpenApiSchema>())
                {
                    StrictNumber(property);
                    if (property.Items is OpenApiSchema item) StrictNumber(item);
                }
            }
            return Task.CompletedTask;
        });
    }

    private static void StrictNumber(OpenApiSchema property)
    {
        if ((property.Type & (JsonSchemaType.Integer | JsonSchemaType.Number)) is not > 0) return;
        property.Type &= ~JsonSchemaType.String;
        property.Pattern = null;
    }

    private static void AddChoices(OpenApiSchema schema, string name, params string[] choices)
    {
        if (schema.Properties?[name] is OpenApiSchema property)
        {
            property.Enum = [.. choices.Select(choice => JsonValue.Create(choice))];
            if ((property.Type & JsonSchemaType.Null) is > 0) property.Enum.Add(null!);
        }
    }
}

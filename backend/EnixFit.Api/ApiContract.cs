using System.Text.Json.Nodes;
using EnixFit.Identity;
using EnixFit.Programs;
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
            if (context.JsonTypeInfo.Type == typeof(WorkoutCommand) &&
                schema.Properties?["occurredAt"] is OpenApiSchema occurredAt)
            {
                // This field uses a custom converter that requires an explicit UTC offset.
                occurredAt.Type = JsonSchemaType.String | JsonSchemaType.Null;
                occurredAt.Format = "date-time";
                occurredAt.Description = "UTC (Z or +00:00). Omit for server time.";
            }
            if (context.JsonTypeInfo.Type == typeof(WorkoutSet) || context.JsonTypeInfo.Type == typeof(WorkoutSegment)
                || context.JsonTypeInfo.Type == typeof(PlanGoal) || context.JsonTypeInfo.Type == typeof(PlanDay))
            {
                // Nullable numbers otherwise inherit the web default permitting JSON strings.
                foreach (var property in schema.Properties!.Values.OfType<OpenApiSchema>())
                {
                    if ((property.Type & (JsonSchemaType.Integer | JsonSchemaType.Number)) is > 0)
                    {
                        property.Type &= ~JsonSchemaType.String;
                        property.Pattern = null;
                    }
                }
            }
            return Task.CompletedTask;
        });
    }

    private static void AddChoices(OpenApiSchema schema, string name, params string[] choices)
    {
        if (schema.Properties?[name] is OpenApiSchema property)
        {
            property.Enum = [.. choices.Select(choice => JsonValue.Create(choice))];
        }
    }
}

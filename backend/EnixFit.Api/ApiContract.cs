using System.Text.Json.Nodes;
using EnixFit.Identity;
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
            return Task.CompletedTask;
        });
    }

    private static void AddChoices(OpenApiSchema schema, string name, string first, string second)
    {
        if (schema.Properties?[name] is OpenApiSchema property)
        {
            property.Enum = [JsonValue.Create(first), JsonValue.Create(second)];
        }
    }
}

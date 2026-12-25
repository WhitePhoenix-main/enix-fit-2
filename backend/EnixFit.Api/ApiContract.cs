using System.Text.Json.Nodes;
using EnixFit.Analytics;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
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
            if (operation.OperationId == "ReadBodyPhoto" &&
                operation.Responses?["200"].Content?["image/png"] is OpenApiMediaType image)
                image.Schema = new OpenApiSchema { Type = JsonSchemaType.String, Format = "binary" };
            if (operation.OperationId == "ExportAccount" &&
                operation.Responses?["200"].Content?["application/zip"] is OpenApiMediaType archive)
                archive.Schema = new OpenApiSchema { Type = JsonSchemaType.String, Format = "binary" };
            return Task.CompletedTask;
        });
        options.AddSchemaTransformer((schema, context, _) =>
        {
            if (context.JsonTypeInfo.Type == typeof(Profile)) schema.Required?.Remove("entitlements");
            if (context.JsonTypeInfo.Type == typeof(Entitlements))
                AddChoices(schema, "tier", "free", "pro", "trainer");
            if (context.JsonTypeInfo.Type == typeof(Profile) || context.JsonTypeInfo.Type == typeof(UpdateProfile))
            {
                AddChoices(schema, "locale", "ru", "en");
                AddChoices(schema, "theme", "dark", "light");
                AddChoices(schema, "unit", "kg", "lb");
            }
            if (context.JsonTypeInfo.Type == typeof(WorkoutSession))
            {
                AddChoices(schema, "status", "active", "paused", "completed", "discarded");
                AddChoices(schema, "importSource", "enix", "fitnotes", "liftosaur");
                schema.Required?.Remove("importSource");
            }
            if (context.JsonTypeInfo.Type == typeof(ActivitySession))
                schema.Required?.Remove("durationUnknown");
            if (context.JsonTypeInfo.Type == typeof(ImportRequest) || context.JsonTypeInfo.Type == typeof(ImportReport))
                AddChoices(schema, "unit", "kg", "lb");
            if (context.JsonTypeInfo.Type == typeof(ImportReport))
                AddChoices(schema, "format", "enix", "liftosaur", "fitnotes");
            if (context.JsonTypeInfo.Type == typeof(ImportWorkout))
                AddChoices(schema, "status", "ready", "duplicate", "invalid", "imported");
            if (context.JsonTypeInfo.Type == typeof(ImportIssue))
                AddChoices(schema, "code", "unmapped", "row", "date", "number", "unit", "exercise",
                    "set", "unsupported", "limit", "inconsistent", "time");
            if (context.JsonTypeInfo.Type == typeof(SocialCommand))
                AddChoices(schema, "action", "visibility", "invite", "cancelInvite", "claim", "accept", "decline",
                    "cancel", "remove", "share", "revoke", "import");
            if (context.JsonTypeInfo.Type == typeof(SocialContact))
                AddChoices(schema, "status", "incoming", "outgoing", "friends");
            if (context.JsonTypeInfo.Type == typeof(CoachCommand))
                AddChoices(schema, "action", "invite", "cancelInvite", "claim", "accept", "decline", "cancel",
                    "revoke", "permissions", "assign", "take", "comment", "seen", "propose", "approve", "reject", "withdraw");
            if (context.JsonTypeInfo.Type == typeof(CoachNotice))
                AddChoices(schema, "kind", "request", "accepted", "assigned", "taken", "comment", "permissions",
                    "proposed", "approved", "rejected");
            if (context.JsonTypeInfo.Type == typeof(CoachLink))
                AddChoices(schema, "status", "pending", "active");
            if (context.JsonTypeInfo.Type == typeof(CoachCommand) || context.JsonTypeInfo.Type == typeof(CoachLink))
                schema.Required?.Remove("setDetails");
            if (context.JsonTypeInfo.Type == typeof(CoachPerformedSet))
            {
                AddChoices(schema, "kind", "work", "warmup");
                AddChoices(schema, "side", "both", "left", "right");
                AddChoices(schema, "load", "bodyweight", "perDumbbell", "total", "added", "assisted");
            }
            if (context.JsonTypeInfo.Type == typeof(CoachWorkout) || context.JsonTypeInfo.Type == typeof(CoachSetDetails))
                AddChoices(schema, "unit", "kg", "lb");
            if (context.JsonTypeInfo.Type == typeof(BodyCommand))
                AddChoices(schema, "action", "addMetric", "addEntry", "editEntry", "removeEntry", "setGoal", "clearGoal");
            if (context.JsonTypeInfo.Type == typeof(BodyCommand) || context.JsonTypeInfo.Type == typeof(BodyEntry) ||
                context.JsonTypeInfo.Type == typeof(BodyGoal))
                AddChoices(schema, "unit", "kg", "lb", "percent", "cm", "in");
            if (context.JsonTypeInfo.Type == typeof(PhotoChange))
                AddChoices(schema, "action", "editDate", "delete");
            if (context.JsonTypeInfo.Type == typeof(PhotoUpload) && schema.Properties?["rgb"] is OpenApiSchema rgb)
            {
                rgb.Type = JsonSchemaType.String;
                rgb.Format = "byte";
                rgb.Description = "Base64 RGB24, top-down rows, exactly width × height × 3 decoded bytes.";
            }
            if (context.JsonTypeInfo.Type == typeof(ProgramPlan))
            {
                AddChoices(schema, "mode", "floating", "fixed");
                AddChoices(schema, "unit", "kg", "lb");
            }
            if (context.JsonTypeInfo.Type == typeof(ProgramCommand))
                AddChoices(schema, "action", "publish", "copy", "move", "skip");
            if (context.JsonTypeInfo.Type == typeof(ProgramBook))
            {
                schema.Required?.Remove("primaryProgramId");
                schema.Required?.Remove("primaryRevision");
            }
            if (context.JsonTypeInfo.Type == typeof(PlanSlot))
                AddChoices(schema, "status", "pending", "started", "done", "skipped");
            if (context.JsonTypeInfo.Type == typeof(PlanGoal))
                AddChoices(schema, "kind", "warmup", "work");
            if (context.JsonTypeInfo.Type == typeof(StrengthSeries))
            {
                AddChoices(schema, "observation", "disabled", "insufficient", "changed", "steady", "decline", "varied");
                AddChoices(schema, "recoveryObservation", "bothDeclined", "notBothDeclined", "incomplete");
                schema.Required?.Remove("recoveryObservation");
            }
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
                AddChoices(schema, "action", "mode", "evaluate", "accept", "reject", "saveBase");
                AddChoices(schema, "mode", "manual", "adaptive");
                schema.Required?.Remove("sourceRevision");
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
                AddChoices(schema, "expiredReason", "rule", "sourceChanged", "plan", "gym", "changed");
                schema.Required?.Remove("restricted");
                schema.Required?.Remove("baseline");
                schema.Required?.Remove("expiredReason");
            }
            if (context.JsonTypeInfo.Type == typeof(EngineBaseline))
                AddChoices(schema, "status", "available", "saved");
            if (context.JsonTypeInfo.Type == typeof(EngineSource))
            {
                AddChoices(schema, "unit", "kg", "lb");
                schema.Required?.Remove("counted");
            }
            if (context.JsonTypeInfo.Type == typeof(EngineResult))
            {
                schema.Required?.Remove("comparableCount");
                schema.Required?.Remove("load");
                AddChoices(schema, "load", "bodyweight", "perDumbbell", "total", "added", "assisted");
                AddChoices(schema, "status", "manual", "unsupported", "insufficient", "hold", "suggest", "conflict");
                AddChoices(schema, "reason", "manual", "invalid", "deload", "unsupported", "mixedTargets", "noWeight",
                    "noHistory", "needTwo", "incomplete", "changed", "unit", "effortMissing", "effortLimit",
                    "effortTarget", "belowRange", "threshold", "confirm", "noGym", "equipment", "step", "increase",
                    "addRep", "oneTime", "sourceChanged");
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
                || type == typeof(BodyCommand) || type == typeof(BodyEntry) || type == typeof(BodyGoal)
                || type == typeof(BodyBook) || type == typeof(BodyPhoto) || type == typeof(PhotoUpload)
                || type == typeof(PhotoChange)
                || type == typeof(SocialBook) || type == typeof(SocialCommand) || type == typeof(SocialShare)
                || type == typeof(CoachBook) || type == typeof(CoachRoom) || type == typeof(CoachAssignment)
                || type == typeof(CoachCommand) || type == typeof(CoachEdit) || type == typeof(CoachSlot)
                || type == typeof(CoachWorkout) || type == typeof(CoachSetDetails) || type == typeof(CoachPerformedSet)
                || type == typeof(ImportSet) || type == typeof(ImportWorkout) || type == typeof(ImportIssue)
                || type == typeof(ProgressPeriod) || type == typeof(ActivitySession)
                || type == typeof(VolumeRow) || type == typeof(StrengthPoint)
                || type == typeof(PlanGoal) || type == typeof(PlanDay) || type == typeof(AppliedTarget)
                || type == typeof(ProgramBook) || type == typeof(PrimaryProgramCommand)
                || type == typeof(PlannerRequest) || type == typeof(PlannerPreview)
                || type == typeof(PlannerDay) || type == typeof(PlannerPatch)
                || type == typeof(EngineCommand) || type == typeof(RuleOptions) || type == typeof(EngineCard)
                || type == typeof(EngineResult) || type == typeof(EngineSource) || type == typeof(EngineBaseline))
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

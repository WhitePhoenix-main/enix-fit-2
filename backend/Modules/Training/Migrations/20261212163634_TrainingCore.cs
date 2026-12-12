using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Training.Migrations
{
    /// <inheritdoc />
    public partial class TrainingCore : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "training");

            migrationBuilder.CreateTable(
                name: "OwnerClocks",
                schema: "training",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Sequence = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OwnerClocks", x => x.OwnerId);
                    table.ForeignKey(
                        name: "FK_OwnerClocks_AspNetUsers_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "identity",
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Sessions",
                schema: "training",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    StartedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    FinishedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    PausedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    PausedMs = table.Column<long>(type: "bigint", nullable: false),
                    TimeZone = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                    Unit = table.Column<string>(type: "character varying(2)", maxLength: 2, nullable: false),
                    RepeatedFrom = table.Column<Guid>(type: "uuid", nullable: true),
                    Content = table.Column<string>(type: "jsonb", nullable: false),
                    RequiresRecalculation = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Sessions", x => new { x.OwnerId, x.Id });
                    table.ForeignKey(
                        name: "FK_Sessions_OwnerClocks_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "training",
                        principalTable: "OwnerClocks",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Operations",
                schema: "training",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    OperationId = table.Column<Guid>(type: "uuid", nullable: false),
                    SessionId = table.Column<Guid>(type: "uuid", nullable: false),
                    Sequence = table.Column<long>(type: "bigint", nullable: false),
                    Fingerprint = table.Column<byte[]>(type: "bytea", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    AppliedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Action = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Operations", x => new { x.OwnerId, x.OperationId });
                    table.ForeignKey(
                        name: "FK_Operations_Sessions_OwnerId_SessionId",
                        columns: x => new { x.OwnerId, x.SessionId },
                        principalSchema: "training",
                        principalTable: "Sessions",
                        principalColumns: new[] { "OwnerId", "Id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_Sequence",
                schema: "training",
                table: "Operations",
                columns: new[] { "OwnerId", "Sequence" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_SessionId",
                schema: "training",
                table: "Operations",
                columns: new[] { "OwnerId", "SessionId" });

            migrationBuilder.CreateIndex(
                name: "IX_Sessions_OwnerId",
                schema: "training",
                table: "Sessions",
                column: "OwnerId",
                unique: true,
                filter: "\"Status\" IN ('active', 'paused')");

            migrationBuilder.CreateIndex(
                name: "IX_Sessions_OwnerId_FinishedAt",
                schema: "training",
                table: "Sessions",
                columns: new[] { "OwnerId", "FinishedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Operations",
                schema: "training");

            migrationBuilder.DropTable(
                name: "Sessions",
                schema: "training");

            migrationBuilder.DropTable(
                name: "OwnerClocks",
                schema: "training");
        }
    }
}

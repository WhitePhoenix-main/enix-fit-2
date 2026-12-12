using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Body.Migrations
{
    /// <inheritdoc />
    public partial class BodyTracking : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "body");

            migrationBuilder.CreateTable(
                name: "PhotoDeletes",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    PhotoId = table.Column<Guid>(type: "uuid", nullable: false),
                    ObjectKey = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: false),
                    DueAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PhotoDeletes", x => new { x.OwnerId, x.PhotoId });
                });

            migrationBuilder.CreateTable(
                name: "States",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_States", x => x.OwnerId);
                    table.ForeignKey(
                        name: "FK_States_AspNetUsers_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "identity",
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Metrics",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Key = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    Name = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: true),
                    NormalizedName = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Metrics", x => new { x.OwnerId, x.Key });
                    table.ForeignKey(
                        name: "FK_Metrics_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "body",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Operations",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    OperationId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    Fingerprint = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Operations", x => new { x.OwnerId, x.OperationId });
                    table.ForeignKey(
                        name: "FK_Operations_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "body",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Photos",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Date = table.Column<DateOnly>(type: "date", nullable: false),
                    Width = table.Column<int>(type: "integer", nullable: false),
                    Height = table.Column<int>(type: "integer", nullable: false),
                    ObjectKey = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Photos", x => new { x.OwnerId, x.Id });
                    table.ForeignKey(
                        name: "FK_Photos_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "body",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Entries",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Metric = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    Date = table.Column<DateOnly>(type: "date", nullable: false),
                    Value = table.Column<decimal>(type: "numeric(7,3)", precision: 7, scale: 3, nullable: false),
                    Unit = table.Column<string>(type: "character varying(7)", maxLength: 7, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Entries", x => new { x.OwnerId, x.Id });
                    table.ForeignKey(
                        name: "FK_Entries_Metrics_OwnerId_Metric",
                        columns: x => new { x.OwnerId, x.Metric },
                        principalSchema: "body",
                        principalTable: "Metrics",
                        principalColumns: new[] { "OwnerId", "Key" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Goals",
                schema: "body",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Metric = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    Value = table.Column<decimal>(type: "numeric(7,3)", precision: 7, scale: 3, nullable: false),
                    Unit = table.Column<string>(type: "character varying(7)", maxLength: 7, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Goals", x => new { x.OwnerId, x.Metric });
                    table.ForeignKey(
                        name: "FK_Goals_Metrics_OwnerId_Metric",
                        columns: x => new { x.OwnerId, x.Metric },
                        principalSchema: "body",
                        principalTable: "Metrics",
                        principalColumns: new[] { "OwnerId", "Key" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Entries_OwnerId_Metric_Date",
                schema: "body",
                table: "Entries",
                columns: new[] { "OwnerId", "Metric", "Date" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Metrics_OwnerId_NormalizedName",
                schema: "body",
                table: "Metrics",
                columns: new[] { "OwnerId", "NormalizedName" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_Revision",
                schema: "body",
                table: "Operations",
                columns: new[] { "OwnerId", "Revision" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_PhotoDeletes_DueAt",
                schema: "body",
                table: "PhotoDeletes",
                column: "DueAt");

            migrationBuilder.CreateIndex(
                name: "IX_Photos_ObjectKey",
                schema: "body",
                table: "Photos",
                column: "ObjectKey",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Entries",
                schema: "body");

            migrationBuilder.DropTable(
                name: "Goals",
                schema: "body");

            migrationBuilder.DropTable(
                name: "Operations",
                schema: "body");

            migrationBuilder.DropTable(
                name: "PhotoDeletes",
                schema: "body");

            migrationBuilder.DropTable(
                name: "Photos",
                schema: "body");

            migrationBuilder.DropTable(
                name: "Metrics",
                schema: "body");

            migrationBuilder.DropTable(
                name: "States",
                schema: "body");
        }
    }
}

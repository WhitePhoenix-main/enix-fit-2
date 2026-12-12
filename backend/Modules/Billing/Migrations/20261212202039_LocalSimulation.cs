using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Billing.Migrations
{
    /// <inheritdoc />
    public partial class LocalSimulation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "billing");

            migrationBuilder.CreateTable(
                name: "States",
                schema: "billing",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Sequence = table.Column<long>(type: "bigint", nullable: false),
                    Tier = table.Column<string>(type: "character varying(7)", maxLength: 7, nullable: false),
                    IssuedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Suspended = table.Column<bool>(type: "boolean", nullable: false)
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
                    table.CheckConstraint("CK_SimulationScope", "\"Sequence\" > 0 AND ((\"Tier\" = 'free' AND \"ExpiresAt\" IS NULL)\nOR (\"Tier\" IN ('pro', 'trainer') AND \"ExpiresAt\" IS NOT NULL\nAND \"ExpiresAt\" = \"IssuedAt\" + interval '24 hours'))");
                });

            migrationBuilder.CreateTable(
                name: "Receipts",
                schema: "billing",
                columns: table => new
                {
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Sequence = table.Column<long>(type: "bigint", nullable: false),
                    Fingerprint = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Receipts", x => x.EventId);
                    table.ForeignKey(
                        name: "FK_Receipts_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "billing",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Receipts_OwnerId_Sequence",
                schema: "billing",
                table: "Receipts",
                columns: new[] { "OwnerId", "Sequence" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Receipts",
                schema: "billing");

            migrationBuilder.DropTable(
                name: "States",
                schema: "billing");
        }
    }
}

using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Progression.Migrations
{
    /// <inheritdoc />
    public partial class EngineCards : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "progression");

            migrationBuilder.CreateTable(
                name: "States",
                schema: "progression",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    Mode = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false)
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
                name: "Cards",
                schema: "progression",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
                    SlotId = table.Column<Guid>(type: "uuid", nullable: false),
                    ItemId = table.Column<Guid>(type: "uuid", nullable: false),
                    GymRevision = table.Column<int>(type: "integer", nullable: true),
                    ChangedRevision = table.Column<int>(type: "integer", nullable: false),
                    Decision = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    AcceptedWeight = table.Column<decimal>(type: "numeric(8,3)", precision: 8, scale: 3, nullable: true),
                    SessionId = table.Column<Guid>(type: "uuid", nullable: true),
                    Snapshot = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Cards", x => new { x.OwnerId, x.Id });
                    table.ForeignKey(
                        name: "FK_Cards_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "progression",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Operations",
                schema: "progression",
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
                        principalSchema: "progression",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Cards_OwnerId_ChangedRevision",
                schema: "progression",
                table: "Cards",
                columns: new[] { "OwnerId", "ChangedRevision" });

            migrationBuilder.CreateIndex(
                name: "IX_Cards_OwnerId_ProgramId_SlotId_ItemId",
                schema: "progression",
                table: "Cards",
                columns: new[] { "OwnerId", "ProgramId", "SlotId", "ItemId" },
                unique: true,
                filter: "\"Decision\" IN ('open', 'accepted')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Cards",
                schema: "progression");

            migrationBuilder.DropTable(
                name: "Operations",
                schema: "progression");

            migrationBuilder.DropTable(
                name: "States",
                schema: "progression");
        }
    }
}

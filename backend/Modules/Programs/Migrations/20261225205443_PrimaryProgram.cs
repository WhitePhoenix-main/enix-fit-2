using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Programs.Migrations
{
    /// <inheritdoc />
    public partial class PrimaryProgram : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PrimaryPrograms",
                schema: "programs",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
                    IsPinned = table.Column<bool>(type: "boolean", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PrimaryPrograms", x => x.OwnerId);
                    table.CheckConstraint("CK_PrimaryRevision", "\"Revision\" > 0");
                    table.ForeignKey(
                        name: "FK_PrimaryPrograms_Programs_OwnerId_ProgramId",
                        columns: x => new { x.OwnerId, x.ProgramId },
                        principalSchema: "programs",
                        principalTable: "Programs",
                        principalColumns: new[] { "OwnerId", "Id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PrimaryPrograms_OwnerId_ProgramId",
                schema: "programs",
                table: "PrimaryPrograms",
                columns: new[] { "OwnerId", "ProgramId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PrimaryPrograms",
                schema: "programs");
        }
    }
}

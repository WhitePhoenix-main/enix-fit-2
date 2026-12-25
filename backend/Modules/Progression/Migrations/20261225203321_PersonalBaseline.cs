using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Progression.Migrations
{
    /// <inheritdoc />
    public partial class PersonalBaseline : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "SavedSourceRevision",
                schema: "progression",
                table: "Cards",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SavedVersion",
                schema: "progression",
                table: "Cards",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Cards_OwnerId_ProgramId_SavedVersion",
                schema: "progression",
                table: "Cards",
                columns: new[] { "OwnerId", "ProgramId", "SavedVersion" },
                unique: true,
                filter: "\"SavedVersion\" IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "CK_PersonalBaseline",
                schema: "progression",
                table: "Cards",
                sql: "(\"SavedVersion\" IS NULL AND \"SavedSourceRevision\" IS NULL) OR (\"SavedVersion\" IS NOT NULL AND \"SavedVersion\" > 1 AND \"SavedSourceRevision\" IS NOT NULL AND \"SavedSourceRevision\" > 0 AND \"Decision\" = 'applied' AND \"SessionId\" IS NOT NULL AND \"AcceptedWeight\" IS NOT NULL)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Cards_OwnerId_ProgramId_SavedVersion",
                schema: "progression",
                table: "Cards");

            migrationBuilder.DropCheckConstraint(
                name: "CK_PersonalBaseline",
                schema: "progression",
                table: "Cards");

            migrationBuilder.DropColumn(
                name: "SavedSourceRevision",
                schema: "progression",
                table: "Cards");

            migrationBuilder.DropColumn(
                name: "SavedVersion",
                schema: "progression",
                table: "Cards");
        }
    }
}

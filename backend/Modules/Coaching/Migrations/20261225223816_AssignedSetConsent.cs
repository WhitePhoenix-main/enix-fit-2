using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Coaching.Migrations
{
    /// <inheritdoc />
    public partial class AssignedSetConsent : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "SetDetails",
                schema: "coaching",
                table: "Links",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddCheckConstraint(
                name: "CK_SetDetailsRequiresConsent",
                schema: "coaching",
                table: "Links",
                sql: "NOT \"SetDetails\" OR (\"Accepted\" AND \"Results\")");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_SetDetailsRequiresConsent",
                schema: "coaching",
                table: "Links");

            migrationBuilder.DropColumn(
                name: "SetDetails",
                schema: "coaching",
                table: "Links");
        }
    }
}

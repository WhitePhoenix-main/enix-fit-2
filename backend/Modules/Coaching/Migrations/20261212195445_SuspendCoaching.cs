using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Coaching.Migrations
{
    /// <inheritdoc />
    public partial class SuspendCoaching : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Suspended",
                schema: "coaching",
                table: "States",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Suspended",
                schema: "coaching",
                table: "States");
        }
    }
}

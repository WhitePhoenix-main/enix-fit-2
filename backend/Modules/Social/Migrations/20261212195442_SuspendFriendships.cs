using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Social.Migrations
{
    /// <inheritdoc />
    public partial class SuspendFriendships : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Suspended",
                schema: "social",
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
                schema: "social",
                table: "States");
        }
    }
}

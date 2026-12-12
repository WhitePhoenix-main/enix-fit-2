using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Identity.Migrations
{
    /// <inheritdoc />
    public partial class AccountDeadline : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "DeleteAt",
                schema: "identity",
                table: "AspNetUsers",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_AspNetUsers_DeleteAt",
                schema: "identity",
                table: "AspNetUsers",
                column: "DeleteAt",
                filter: "\"DeleteAt\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_AspNetUsers_DeleteAt",
                schema: "identity",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "DeleteAt",
                schema: "identity",
                table: "AspNetUsers");
        }
    }
}

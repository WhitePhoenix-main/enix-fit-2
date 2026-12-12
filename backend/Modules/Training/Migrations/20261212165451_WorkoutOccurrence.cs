using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Training.Migrations
{
    /// <inheritdoc />
    public partial class WorkoutOccurrence : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Operations_OwnerId_SessionId",
                schema: "training",
                table: "Operations");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "OccurredAt",
                schema: "training",
                table: "Operations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.Sql("""
                UPDATE training."Operations" SET "OccurredAt" = "AppliedAt";
                ALTER TABLE training."Operations" ALTER COLUMN "OccurredAt" SET NOT NULL;
                """);

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_SessionId_Revision",
                schema: "training",
                table: "Operations",
                columns: new[] { "OwnerId", "SessionId", "Revision" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Operations_OwnerId_SessionId_Revision",
                schema: "training",
                table: "Operations");

            migrationBuilder.DropColumn(
                name: "OccurredAt",
                schema: "training",
                table: "Operations");

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_SessionId",
                schema: "training",
                table: "Operations",
                columns: new[] { "OwnerId", "SessionId" });
        }
    }
}

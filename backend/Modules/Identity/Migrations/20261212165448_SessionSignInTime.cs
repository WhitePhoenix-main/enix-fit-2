using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Identity.Migrations
{
    /// <inheritdoc />
    public partial class SessionSignInTime : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "SignedInAt",
                schema: "identity",
                table: "Sessions",
                type: "timestamp with time zone",
                nullable: true);

            // Existing sessions have a fixed 14-day server lifetime. Do not renew
            // offline access for them by using the migration's execution time.
            migrationBuilder.Sql("""
                UPDATE identity."Sessions" SET "SignedInAt" = "ExpiresAt" - interval '336 hours';
                ALTER TABLE identity."Sessions" ALTER COLUMN "SignedInAt" SET NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SignedInAt",
                schema: "identity",
                table: "Sessions");
        }
    }
}

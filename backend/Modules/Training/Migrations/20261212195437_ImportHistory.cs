using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Training.Migrations
{
    /// <inheritdoc />
    public partial class ImportHistory : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ImportReceipts",
                schema: "training",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    OperationId = table.Column<Guid>(type: "uuid", nullable: false),
                    Fingerprint = table.Column<byte[]>(type: "bytea", nullable: false),
                    Report = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ImportReceipts", x => new { x.OwnerId, x.OperationId });
                    table.ForeignKey(
                        name: "FK_ImportReceipts_OwnerClocks_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "training",
                        principalTable: "OwnerClocks",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ImportSources",
                schema: "training",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    SourceKey = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    SessionId = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ImportSources", x => new { x.OwnerId, x.SourceKey });
                    table.ForeignKey(
                        name: "FK_ImportSources_Sessions_OwnerId_SessionId",
                        columns: x => new { x.OwnerId, x.SessionId },
                        principalSchema: "training",
                        principalTable: "Sessions",
                        principalColumns: new[] { "OwnerId", "Id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ImportSources_OwnerId_SessionId",
                schema: "training",
                table: "ImportSources",
                columns: new[] { "OwnerId", "SessionId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ImportReceipts",
                schema: "training");

            migrationBuilder.DropTable(
                name: "ImportSources",
                schema: "training");
        }
    }
}

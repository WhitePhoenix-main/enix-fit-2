using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Social.Migrations
{
    /// <inheritdoc />
    public partial class Friendships : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "social");

            migrationBuilder.CreateTable(
                name: "States",
                schema: "social",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    ShowName = table.Column<bool>(type: "boolean", nullable: false)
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
                name: "Contacts",
                schema: "social",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    FirstId = table.Column<Guid>(type: "uuid", nullable: false),
                    SecondId = table.Column<Guid>(type: "uuid", nullable: false),
                    FirstInvited = table.Column<bool>(type: "boolean", nullable: false),
                    FirstAlias = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    SecondAlias = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    Accepted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Contacts", x => x.Id);
                    table.CheckConstraint("CK_OrderedPair", "\"FirstId\" < \"SecondId\"");
                    table.ForeignKey(
                        name: "FK_Contacts_States_FirstId",
                        column: x => x.FirstId,
                        principalSchema: "social",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_Contacts_States_SecondId",
                        column: x => x.SecondId,
                        principalSchema: "social",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Invites",
                schema: "social",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Digest = table.Column<byte[]>(type: "bytea", nullable: false),
                    Alias = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: true),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Invites", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Invites_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "social",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Operations",
                schema: "social",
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
                        principalSchema: "social",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Grants",
                schema: "social",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ContactId = table.Column<Guid>(type: "uuid", nullable: false),
                    SenderId = table.Column<Guid>(type: "uuid", nullable: false),
                    RecipientId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
                    Version = table.Column<int>(type: "integer", nullable: false),
                    Name = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Snapshot = table.Column<string>(type: "jsonb", nullable: false),
                    CopyId = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Grants", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Grants_Contacts_ContactId",
                        column: x => x.ContactId,
                        principalSchema: "social",
                        principalTable: "Contacts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Contacts_FirstId_SecondId",
                schema: "social",
                table: "Contacts",
                columns: new[] { "FirstId", "SecondId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Contacts_SecondId",
                schema: "social",
                table: "Contacts",
                column: "SecondId");

            migrationBuilder.CreateIndex(
                name: "IX_Grants_ContactId_SenderId_ProgramId_Version",
                schema: "social",
                table: "Grants",
                columns: new[] { "ContactId", "SenderId", "ProgramId", "Version" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Invites_Digest",
                schema: "social",
                table: "Invites",
                column: "Digest",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Invites_OwnerId",
                schema: "social",
                table: "Invites",
                column: "OwnerId",
                unique: true,
                filter: "\"Alias\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_Revision",
                schema: "social",
                table: "Operations",
                columns: new[] { "OwnerId", "Revision" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Grants",
                schema: "social");

            migrationBuilder.DropTable(
                name: "Invites",
                schema: "social");

            migrationBuilder.DropTable(
                name: "Operations",
                schema: "social");

            migrationBuilder.DropTable(
                name: "Contacts",
                schema: "social");

            migrationBuilder.DropTable(
                name: "States",
                schema: "social");
        }
    }
}

using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Coaching.Migrations
{
    /// <inheritdoc />
    public partial class TrainerWorkspace : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "coaching");

            migrationBuilder.CreateTable(
                name: "States",
                schema: "coaching",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false)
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
                name: "Invites",
                schema: "coaching",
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
                        principalSchema: "coaching",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Links",
                schema: "coaching",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    FirstId = table.Column<Guid>(type: "uuid", nullable: false),
                    SecondId = table.Column<Guid>(type: "uuid", nullable: false),
                    FirstCoaches = table.Column<bool>(type: "boolean", nullable: false),
                    CoachAlias = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    ClientAlias = table.Column<string>(type: "character varying(36)", maxLength: 36, nullable: false),
                    Accepted = table.Column<bool>(type: "boolean", nullable: false),
                    Results = table.Column<bool>(type: "boolean", nullable: false),
                    Feedback = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Links", x => x.Id);
                    table.CheckConstraint("CK_FeedbackRequiresResults", "NOT \"Feedback\" OR \"Results\"");
                    table.CheckConstraint("CK_OrderedPair", "\"FirstId\" < \"SecondId\"");
                    table.ForeignKey(
                        name: "FK_Links_States_FirstId",
                        column: x => x.FirstId,
                        principalSchema: "coaching",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_Links_States_SecondId",
                        column: x => x.SecondId,
                        principalSchema: "coaching",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Operations",
                schema: "coaching",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    OperationId = table.Column<Guid>(type: "uuid", nullable: false),
                    LinkId = table.Column<Guid>(type: "uuid", nullable: true),
                    Action = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    Fingerprint = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Operations", x => new { x.OwnerId, x.OperationId });
                    table.ForeignKey(
                        name: "FK_Operations_States_OwnerId",
                        column: x => x.OwnerId,
                        principalSchema: "coaching",
                        principalTable: "States",
                        principalColumn: "OwnerId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Assignments",
                schema: "coaching",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    LinkId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
                    Version = table.Column<int>(type: "integer", nullable: false),
                    Snapshot = table.Column<string>(type: "jsonb", nullable: false),
                    CopyId = table.Column<Guid>(type: "uuid", nullable: true),
                    ManagedVersion = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Assignments", x => x.Id);
                    table.CheckConstraint("CK_Taken", "(\"CopyId\" IS NULL AND \"ManagedVersion\" = 0) OR (\"CopyId\" IS NOT NULL AND \"ManagedVersion\" > 0)");
                    table.ForeignKey(
                        name: "FK_Assignments_Links_LinkId",
                        column: x => x.LinkId,
                        principalSchema: "coaching",
                        principalTable: "Links",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Messages",
                schema: "coaching",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    LinkId = table.Column<Guid>(type: "uuid", nullable: false),
                    WorkoutId = table.Column<Guid>(type: "uuid", nullable: false),
                    ByCoach = table.Column<bool>(type: "boolean", nullable: false),
                    Text = table.Column<string>(type: "character varying(700)", maxLength: 700, nullable: false),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Messages", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Messages_Links_LinkId",
                        column: x => x.LinkId,
                        principalSchema: "coaching",
                        principalTable: "Links",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Notices",
                schema: "coaching",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    LinkId = table.Column<Guid>(type: "uuid", nullable: false),
                    RecipientId = table.Column<Guid>(type: "uuid", nullable: false),
                    Kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Seen = table.Column<bool>(type: "boolean", nullable: false),
                    ProposalId = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Notices", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Notices_Links_LinkId",
                        column: x => x.LinkId,
                        principalSchema: "coaching",
                        principalTable: "Links",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Proposals",
                schema: "coaching",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    AssignmentId = table.Column<Guid>(type: "uuid", nullable: false),
                    Payload = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Proposals", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Proposals_Assignments_AssignmentId",
                        column: x => x.AssignmentId,
                        principalSchema: "coaching",
                        principalTable: "Assignments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Assignments_CopyId",
                schema: "coaching",
                table: "Assignments",
                column: "CopyId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Assignments_LinkId_ProgramId_Version",
                schema: "coaching",
                table: "Assignments",
                columns: new[] { "LinkId", "ProgramId", "Version" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Invites_Digest",
                schema: "coaching",
                table: "Invites",
                column: "Digest",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Invites_OwnerId",
                schema: "coaching",
                table: "Invites",
                column: "OwnerId",
                unique: true,
                filter: "\"Alias\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Links_FirstId_SecondId",
                schema: "coaching",
                table: "Links",
                columns: new[] { "FirstId", "SecondId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Links_SecondId",
                schema: "coaching",
                table: "Links",
                column: "SecondId");

            migrationBuilder.CreateIndex(
                name: "IX_Messages_LinkId_WorkoutId_At",
                schema: "coaching",
                table: "Messages",
                columns: new[] { "LinkId", "WorkoutId", "At" });

            migrationBuilder.CreateIndex(
                name: "IX_Notices_LinkId",
                schema: "coaching",
                table: "Notices",
                column: "LinkId");

            migrationBuilder.CreateIndex(
                name: "IX_Notices_RecipientId_At",
                schema: "coaching",
                table: "Notices",
                columns: new[] { "RecipientId", "At" });

            migrationBuilder.CreateIndex(
                name: "IX_Operations_OwnerId_Revision",
                schema: "coaching",
                table: "Operations",
                columns: new[] { "OwnerId", "Revision" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Proposals_AssignmentId",
                schema: "coaching",
                table: "Proposals",
                column: "AssignmentId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Invites",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "Messages",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "Notices",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "Operations",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "Proposals",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "Assignments",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "Links",
                schema: "coaching");

            migrationBuilder.DropTable(
                name: "States",
                schema: "coaching");
        }
    }
}

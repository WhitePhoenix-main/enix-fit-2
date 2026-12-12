using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EnixFit.Exercises.Migrations
{
    /// <inheritdoc />
    public partial class ExerciseLibrary : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "exercises");

            migrationBuilder.CreateTable(
                name: "CustomExercises",
                schema: "exercises",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Muscle = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Equipment = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Movement = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Load = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Instructions = table.Column<string>(type: "character varying(1200)", maxLength: 1200, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CustomExercises", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Gyms",
                schema: "exercises",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Gyms", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Notes",
                schema: "exercises",
                columns: table => new
                {
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    ExerciseId = table.Column<Guid>(type: "uuid", nullable: false),
                    Text = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Notes", x => new { x.OwnerId, x.ExerciseId });
                });

            migrationBuilder.CreateTable(
                name: "GymItems",
                schema: "exercises",
                columns: table => new
                {
                    GymId = table.Column<Guid>(type: "uuid", nullable: false),
                    Equipment = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    Unit = table.Column<string>(type: "character varying(2)", maxLength: 2, nullable: false),
                    Weights = table.Column<decimal[]>(type: "numeric(8,3)[]", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GymItems", x => new { x.GymId, x.Equipment });
                    table.ForeignKey(
                        name: "FK_GymItems_Gyms_GymId",
                        column: x => x.GymId,
                        principalSchema: "exercises",
                        principalTable: "Gyms",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CustomExercises_OwnerId",
                schema: "exercises",
                table: "CustomExercises",
                column: "OwnerId");

            migrationBuilder.CreateIndex(
                name: "IX_Gyms_OwnerId",
                schema: "exercises",
                table: "Gyms",
                column: "OwnerId");

            // Only the UUID is shared. Identity does not expose its EF model to Exercises.
            foreach (var table in new[] { "CustomExercises", "Gyms", "Notes" })
            {
                migrationBuilder.AddForeignKey(
                    name: $"FK_{table}_AspNetUsers_OwnerId",
                    schema: "exercises",
                    table: table,
                    column: "OwnerId",
                    principalSchema: "identity",
                    principalTable: "AspNetUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            }
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CustomExercises",
                schema: "exercises");

            migrationBuilder.DropTable(
                name: "GymItems",
                schema: "exercises");

            migrationBuilder.DropTable(
                name: "Notes",
                schema: "exercises");

            migrationBuilder.DropTable(
                name: "Gyms",
                schema: "exercises");
        }
    }
}

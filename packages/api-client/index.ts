import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

export const api = createClient<paths>({
  credentials: "same-origin",
  cache: "no-store",
});
export async function checkReady() {
  const { data } = await api.GET("/api/health/ready", {
    signal: AbortSignal.timeout(6000),
  });
  if (data?.status !== "healthy") throw new Error("Readiness check failed");
  return data.status;
}

type Models = components["schemas"];
export type Profile = Models["Profile"];
export type Settings = Models["UpdateProfile"];
export type Credentials = Models["Credentials"];
export class AccountError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly retryAfter = 0,
    readonly deleteAt?: string,
  ) {
    super("Account request failed (" + status + ")");
  }
}
export const isFeatureRequired = (cause: unknown) =>
  cause instanceof AccountError &&
  cause.status === 403 &&
  cause.code === "feature_required";
const checked = <T>(result: {
  data?: T;
  error?: unknown;
  response: Response;
}) => {
  if (!result.response.ok || result.data == null) {
    const retry = result.response.headers.get("Retry-After");
    const delay = retry
      ? /^\d+$/.test(retry)
        ? Number(retry) * 1000
        : Date.parse(retry) - Date.now()
      : 0;
    const code = (result.error as { code?: unknown } | undefined)?.code;
    const deadline = (result.error as { deleteAt?: unknown } | undefined)
      ?.deleteAt;
    throw new AccountError(
      result.response.status,
      typeof code === "string" ? code : undefined,
      Math.max(0, delay || 0),
      code === "deletion_pending" &&
        typeof deadline === "string" &&
        Number.isFinite(Date.parse(deadline))
        ? deadline
        : undefined,
    );
  }
  return result.data;
};

export async function getProfile(signal: AbortSignal) {
  const request = await api.GET("/api/v1/profile", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  return request.response.status === 401 ? null : checked(request);
}

async function mutation(expectedId: string | null) {
  const { token, id } = checked(
    await api.GET("/api/v1/auth/csrf", { signal: AbortSignal.timeout(8000) }),
  );
  // A different tab may have replaced the cookie while this form was open.
  if (id !== expectedId) throw new AccountError(409, "actor_changed");
  return {
    params: { header: { "X-CSRF-TOKEN": token } },
    signal: AbortSignal.timeout(15000),
  };
}

export async function authenticate(
  intent: "login" | "register",
  body: Credentials,
) {
  const options = { ...(await mutation(null)), body };
  return checked(
    intent === "login"
      ? await api.POST("/api/v1/auth/login", options)
      : await api.POST("/api/v1/auth/register", options),
  );
}
export async function putProfile(id: string, body: Settings) {
  return checked(
    await api.PUT("/api/v1/profile", { ...(await mutation(id)), body }),
  );
}
export async function revokeSession(id: string) {
  const { response } = await api.POST(
    "/api/v1/auth/logout",
    await mutation(id),
  );
  if (!response.ok && response.status !== 401)
    throw new AccountError(response.status);
}

export type Exercise = Models["Exercise"];
export type Library = Models["Library"];
export type NewExercise = Models["NewExercise"];
export type Gym = Models["Gym"];
export type NewGym = Models["NewGym"];
export type GymItem = Models["GymItem"];

export async function getLibrary(userId: string, signal: AbortSignal) {
  const library = checked(
    await api.GET("/api/v1/library", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    }),
  );
  if (library.userId !== userId) throw new AccountError(409);
  return library;
}
export async function addExercise(userId: string, body: NewExercise) {
  return checked(
    await api.POST("/api/v1/exercises", { ...(await mutation(userId)), body }),
  );
}
export async function saveNote(userId: string, id: string, text: string) {
  const { params, signal } = await mutation(userId);
  return checked(
    await api.PUT("/api/v1/exercises/{id}/note", {
      params: { ...params, path: { id } },
      body: { text },
      signal,
    }),
  );
}
export async function saveGym(
  userId: string,
  id: string | undefined,
  body: NewGym,
) {
  const { params, signal } = await mutation(userId);
  if (id)
    return checked(
      await api.PUT("/api/v1/gyms/{id}", {
        params: { ...params, path: { id } },
        body,
        signal,
      }),
    );
  return checked(await api.POST("/api/v1/gyms", { params, body, signal }));
}

export type TrainingLog = Models["TrainingLog"];
export type WorkoutSession = Models["WorkoutSession"];
export type WorkoutData = Models["WorkoutData"];
export type WorkoutCommand = Models["WorkoutCommand"];
export type WorkoutEntry = Models["WorkoutEntry"];
export type ExerciseSnapshot = Models["ExerciseSnapshot"];
export type WorkoutSet = Models["WorkoutSet"];
export type WorkoutSegment = Models["WorkoutSegment"];

export async function getTraining(userId: string, signal: AbortSignal) {
  const log = checked(
    await api.GET("/api/v1/training", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    }),
  );
  if (log.userId !== userId) throw new AccountError(409);
  return log;
}
export async function saveWorkout(userId: string, body: WorkoutCommand) {
  return (await applyWorkout(userId, body)).session;
}

export async function applyWorkout(userId: string, body: WorkoutCommand) {
  const { params, signal } = await mutation(userId);
  const result = await api.POST("/api/v1/training/operations", {
    params: { header: { ...params.header, "X-Expected-Actor": userId } },
    signal,
    body,
  });
  return {
    session: checked(result),
    operationId: result.response.headers.get("X-Operation-Id"),
    revision: Number(result.response.headers.get("X-Applied-Revision")),
  };
}

export async function offlineAccess(userId: string) {
  const access = checked(
    await api.GET("/api/v1/offline/access", {
      signal: AbortSignal.timeout(8000),
    }),
  );
  if (access.userId !== userId) throw new AccountError(409, "actor_changed");
  return access;
}
export async function getSession(userId: string, id: string) {
  const result = await api.GET("/api/v1/training/{id}", {
    params: { path: { id }, header: { "X-Expected-Actor": userId } },
    signal: AbortSignal.timeout(8000),
  });
  return result.response.status === 404 ? null : checked(result);
}

export type ProgramBook = Models["ProgramBook"];
export type PrimaryProgramCommand = Models["PrimaryProgramCommand"];
export type ProgramView = Models["ProgramView"];
export type ProgramPlan = Models["ProgramPlan"];
export type PlanBlock = Models["PlanBlock"];
export type PlanWeek = Models["PlanWeek"];
export type PlanDay = Models["PlanDay"];
export type PlanItem = Models["PlanItem"];
export type PlanGoal = Models["PlanGoal"];
export type PlanSlot = Models["PlanSlot"];
export type ProgramCommand = Models["ProgramCommand"];
export type PlanReference = Models["PlanReference"];
export type PlanSnapshot = Models["PlanSnapshot"];

export async function getPrograms(userId: string, signal: AbortSignal) {
  const book = checked(
    await api.GET("/api/v1/programs", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    }),
  );
  if (book.userId !== userId) throw new AccountError(409, "actor_changed");
  return book;
}
export async function setPrimaryProgram(
  userId: string,
  body: PrimaryProgramCommand,
) {
  const { params, signal } = await mutation(userId);
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/programs/primary", {
        params: { header: { ...params.header, "X-Expected-Actor": userId } },
        body,
        signal,
      }),
    ),
  );
}

export async function changeProgram(userId: string, body: ProgramCommand) {
  const { params, signal } = await mutation(userId);
  return checked(
    await api.POST("/api/v1/programs/operations", {
      params: { header: { ...params.header, "X-Expected-Actor": userId } },
      body,
      signal,
    }),
  );
}

export type EngineBook = Models["EngineBook"];
export type EngineCommand = Models["EngineCommand"];
export type EngineCard = Models["EngineCard"];
export type EngineResult = Models["EngineResult"];
export type EngineSource = Models["EngineSource"];
export type RuleOptions = Models["RuleOptions"];
export type AppliedTarget = Models["AppliedTarget"];

function currentBook<T extends { userId: string }>(userId: string, book: T) {
  if (book.userId !== userId) throw new AccountError(409, "actor_changed");
  return book;
}
export async function getEngine(userId: string, signal: AbortSignal) {
  return currentBook(
    userId,
    checked(
      await api.GET("/api/v1/engine", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      }),
    ),
  );
}
export async function changeEngine(userId: string, body: EngineCommand) {
  const { params, signal } = await mutation(userId);
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/engine/operations", {
        params: { header: { ...params.header, "X-Expected-Actor": userId } },
        signal,
        body,
      }),
    ),
  );
}

export type AnalyticsReport = Models["AnalyticsReport"];
export type ProgressPeriod = Models["ProgressPeriod"];
export type ActivityDay = Models["ActivityDay"];
export type ActivitySession = Models["ActivitySession"];
export type VolumeRow = Models["VolumeRow"];
export type MuscleRow = Models["MuscleRow"];
export type EffortBin = Models["EffortBin"];
export type StrengthSeries = Models["StrengthSeries"];
export type StrengthPoint = Models["StrengthPoint"];
export type BestSet = Models["BestSet"];
export async function getAnalytics(
  userId: string,
  query: { from: string; to: string; compareFrom?: string; compareTo?: string },
  signal: AbortSignal,
) {
  const report = checked(
    await api.GET("/api/v1/analytics", {
      params: { query },
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    }),
  );
  if (report.userId !== userId) throw new AccountError(409, "actor_changed");
  return report;
}

export type PlannerRequest = Models["PlannerRequest"];
export type PlannerPreview = Models["PlannerPreview"];
export type PlannerDay = Models["PlannerDay"];
export type PlannerPick = Models["PlannerPick"];
export type PlannerIssue = Models["PlannerIssue"];
export type PlannerPatch = Models["PlannerPatch"];

export async function previewPlan(
  userId: string,
  body: PlannerRequest,
  signal: AbortSignal,
) {
  const csrf = await mutation(userId);
  const preview = checked(
    await api.POST("/api/v1/engine/preview", {
      params: { header: { ...csrf.params.header, "X-Expected-Actor": userId } },
      signal: AbortSignal.any([signal, csrf.signal]),
      body,
    }),
  );
  if (preview.userId !== userId) throw new AccountError(409, "actor_changed");
  return preview;
}

export type BodyBook = Models["BodyBook"];
export type BodyEntry = Models["BodyEntry"];
export type BodyPhoto = Models["BodyPhoto"];
export type BodyGoal = Models["BodyGoal"];
export type BodyMetric = Models["BodyMetric"];
export type BodyCommand = Models["BodyCommand"];
export type PhotoUpload = Models["PhotoUpload"];
export type PhotoChange = Models["PhotoChange"];

async function actorMutation(userId: string) {
  const { params, signal } = await mutation(userId);
  return {
    params: { header: { ...params.header, "X-Expected-Actor": userId } },
    signal,
  };
}

export async function getBody(userId: string, signal: AbortSignal) {
  return currentBook(
    userId,
    checked(
      await api.GET("/api/v1/body", {
        params: { header: { "X-Expected-Actor": userId } },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      }),
    ),
  );
}
export async function changeBody(userId: string, body: BodyCommand) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/body/operations", {
        ...(await actorMutation(userId)),
        body,
      }),
    ),
  );
}
export async function uploadBodyPhoto(userId: string, body: PhotoUpload) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/body/photos/upload", {
        ...(await actorMutation(userId)),
        body,
        signal: AbortSignal.timeout(60000),
      }),
    ),
  );
}
export async function changeBodyPhoto(userId: string, body: PhotoChange) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/body/photos/operations", {
        ...(await actorMutation(userId)),
        body,
      }),
    ),
  );
}
export async function readBodyPhoto(
  userId: string,
  id: string,
  signal: AbortSignal,
): Promise<Blob> {
  const file = checked(
    await api.GET("/api/v1/body/photos/{id}", {
      params: { path: { id }, header: { "X-Expected-Actor": userId } },
      parseAs: "blob",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    }),
  );
  if (file.type !== "image/png" || !file.size) throw new AccountError(502);
  return file;
}

export type SocialBook = Models["SocialBook"];
export type SocialInvite = Models["SocialInvite"];
export type SocialContact = Models["SocialContact"];
export type SocialShare = Models["SocialShare"];
export type SharePreview = Models["SharePreview"];
export type SocialCommand = Models["SocialCommand"];
export type PlanExerciseName = Models["PlanExerciseName"];

export async function getSocial(userId: string, signal: AbortSignal) {
  return currentBook(
    userId,
    checked(
      await api.GET("/api/v1/social", {
        params: { header: { "X-Expected-Actor": userId } },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      }),
    ),
  );
}
export async function getShare(
  userId: string,
  id: string,
  signal: AbortSignal,
) {
  const result = currentBook(
    userId,
    checked(
      await api.GET("/api/v1/social/shares/{id}", {
        params: { header: { "X-Expected-Actor": userId }, path: { id } },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      }),
    ),
  );
  if (result.share.id !== id) throw new AccountError(409, "actor_changed");
  return result;
}
export async function changeSocial(userId: string, body: SocialCommand) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/social/operations", {
        ...(await actorMutation(userId)),
        body,
      }),
    ),
  );
}

export type CoachBook = Models["CoachBook"];
export type CoachInvite = Models["CoachInvite"];
export type CoachLink = Models["CoachLink"];
export type CoachNotice = Models["CoachNotice"];
export type CoachRoom = Models["CoachRoom"];
export type CoachAssignment = Models["CoachAssignment"];
export type CoachWorkout = Models["CoachWorkout"];
export type CoachPerformedSet = Models["CoachPerformedSet"];
export type CoachSetDetails = Models["CoachSetDetails"];
export type CoachMessage = Models["CoachMessage"];
export type CoachSlot = Models["CoachSlot"];
export type CoachEdit = Models["CoachEdit"];
export type CoachProposal = Models["CoachProposal"];
export type CoachCommand = Models["CoachCommand"];

export async function getCoaching(userId: string, signal: AbortSignal) {
  return currentBook(
    userId,
    checked(
      await api.GET("/api/v1/coaching", {
        params: { header: { "X-Expected-Actor": userId } },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      }),
    ),
  );
}
export async function getCoachRoom(
  userId: string,
  id: string,
  signal: AbortSignal,
) {
  const result = currentBook(
    userId,
    checked(
      await api.GET("/api/v1/coaching/links/{id}", {
        params: { header: { "X-Expected-Actor": userId }, path: { id } },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      }),
    ),
  );
  if (result.link.id !== id) throw new AccountError(409, "actor_changed");
  return result;
}
export async function getCoachSetDetails(
  scope: Omit<CoachSetDetails, "sets">,
  signal: AbortSignal,
) {
  const { userId, linkId, accessRevision, workoutId, revision } = scope;
  const response = await api.GET(
    "/api/v1/coaching/links/{id}/workouts/{workoutId}/sets",
    {
      params: {
        header: { "X-Expected-Actor": userId },
        path: { id: linkId, workoutId },
        query: { revision, accessRevision },
      },
      signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
      cache: "no-store",
    },
  );
  const data = currentBook(userId, checked(response));
  if (
    !response.response.headers
      .get("cache-control")
      ?.split(",")
      .some((s) => s.trim().toLowerCase() === "no-store") ||
    data.linkId !== linkId ||
    data.accessRevision !== accessRevision ||
    data.workoutId !== workoutId ||
    data.revision !== revision ||
    data.assignmentId !== scope.assignmentId ||
    data.unit !== scope.unit
  )
    throw new AccountError(409, "actor_changed");
  return data.sets;
}
export async function changeCoaching(userId: string, body: CoachCommand) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/coaching/operations", {
        ...(await actorMutation(userId)),
        body,
      }),
    ),
  );
}

export type ImportReport = Models["ImportReport"];
export type ImportSet = Models["ImportSet"];
export type ImportWorkout = Models["ImportWorkout"];
export type ImportIssue = Models["ImportIssue"];
export type ImportCommit = Models["ImportCommit"];
export type ImportRequest = Models["ImportRequest"];
export type ImportMapping = Models["ImportMapping"];
export type DeletionStatus = Models["DeletionStatus"];

export async function previewImport(
  userId: string,
  body: ImportRequest,
  signal: AbortSignal,
) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/training/import/preview", {
        ...(await actorMutation(userId)),
        body,
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      }),
    ),
  );
}

export async function commitImport(userId: string, body: ImportCommit) {
  return currentBook(
    userId,
    checked(
      await api.POST("/api/v1/training/import/commit", {
        ...(await actorMutation(userId)),
        body,
        signal: AbortSignal.timeout(60000),
      }),
    ),
  );
}

export async function downloadArchive(
  userId: string,
  password: string,
  signal: AbortSignal,
) {
  const blob = checked(
    await api.POST("/api/v1/account/export", {
      ...(await actorMutation(userId)),
      body: { password },
      parseAs: "blob",
      signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
    }),
  );
  if (blob.type !== "application/zip" || !blob.size)
    throw new AccountError(502);
  return blob;
}

export async function scheduleDeletion(userId: string, password: string) {
  const result = checked(
    await api.POST("/api/v1/account/deletion", {
      ...(await actorMutation(userId)),
      body: { password, confirm: true },
    }),
  );
  if (!Number.isFinite(Date.parse(result.deleteAt)))
    throw new AccountError(502);
  return result;
}

export async function cancelDeletion(body: Credentials) {
  const { response } = await api.POST("/api/v1/auth/cancel-deletion", {
    ...(await mutation(null)),
    body,
  });
  if (response.status !== 204) throw new AccountError(response.status);
}

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockQuery,
  mockRequireApiAuth,
  mockRequireApiRole,
  mockRequireApiStudioAccess,
  mockCanManageCourse,
  mockLessonBelongsToCourse,
  mockGetCourseIdForLesson,
  mockPutObject,
  mockGetObjectBuffer,
  mockVideoQueueAdd,
  mockVideoQueueGetJob,
  mockJobRemove,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockRequireApiRole: vi.fn(),
  mockRequireApiStudioAccess: vi.fn(),
  mockCanManageCourse: vi.fn(),
  mockLessonBelongsToCourse: vi.fn(),
  mockGetCourseIdForLesson: vi.fn(),
  mockPutObject: vi.fn(),
  mockGetObjectBuffer: vi.fn(),
  mockVideoQueueAdd: vi.fn(),
  mockVideoQueueGetJob: vi.fn(),
  mockJobRemove: vi.fn(async () => undefined),
  mockLogAudit: vi.fn(async () => undefined),
}));

vi.mock("../db", () => ({
  query: mockQuery,
}));

vi.mock("../auth", () => ({
  requireApiAuth: mockRequireApiAuth,
  requireApiRole: mockRequireApiRole,
  requireApiStudioAccess: mockRequireApiStudioAccess,
}));

vi.mock("../permissions", () => ({
  canManageCourse: mockCanManageCourse,
  lessonBelongsToCourse: mockLessonBelongsToCourse,
  getCourseIdForLesson: mockGetCourseIdForLesson,
}));

vi.mock("../storage", () => ({
  putObject: mockPutObject,
  getObjectBuffer: mockGetObjectBuffer,
  getActiveStorageDriver: vi.fn(() => "s3"),
}));

vi.mock("../queues", async () => {
  return {
    getVideoQueue: () => ({
      add: mockVideoQueueAdd,
      getJob: mockVideoQueueGetJob,
    }),
  };
});

vi.mock("../audit", () => ({
  logAudit: mockLogAudit,
}));

vi.mock("../google", () => ({
  downloadGoogleDriveFile: vi.fn(),
}));

import { POST as studioCompletePost } from "../../app/api/studio/projects/[projectId]/uploads/complete/route";
import { POST as teachUploadPost } from "../../app/api/teach/courses/[id]/upload/route";
import { POST as adminVideoJobsPost } from "../../app/api/admin/video-jobs/route";
import { processVideoJob } from "../../worker/jobs";

const TEACHER_ID = "00000000-0000-4000-8000-000000000002";
const ADMIN_ID = "00000000-0000-4000-8000-000000000001";
const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ASSET_ID = "22222222-2222-4222-8222-222222222222";
const COURSE_ID = "33333333-3333-4333-8333-333333333333";
const LESSON_ID = "44444444-4444-4444-8444-444444444444";
const VIDEO_JOB_ID = "55555555-5555-4555-8555-555555555555";

describe("Tier 5: Studio videoJobId/bullmq_job_id, octet-stream .mp4 fallback, worker storage_driver sync & admin video-jobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uploads/complete creates video_jobs RETURNING id, passes videoJobId to BullMQ, stores bullmq_job_id, and syncs s3_presigned size/duration", async () => {
    mockRequireApiStudioAccess.mockResolvedValueOnce({
      user: {
        id: TEACHER_ID,
        email: "teacher@frateli.edu",
        fullName: "Teacher",
        role: "teacher",
        status: "active",
        preferredLocale: "es",
        videoEditorEnabled: true,
        storageQuotaBytes: 50_000_000,
      },
    });
    mockGetCourseIdForLesson.mockResolvedValueOnce(COURSE_ID);
    mockCanManageCourse.mockResolvedValueOnce(true);
    mockVideoQueueAdd.mockResolvedValueOnce({ id: "bull-job-999" });

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ owner_id: TEACHER_ID, latest_asset_id: ASSET_ID, lesson_id: null, content_locale: "es" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: ASSET_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ used_bytes: "1000" }], rowCount: 1 }) // quota check
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // s3_presigned UPDATE video_assets
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // UPDATE video_projects
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // UPDATE lessons
      .mockResolvedValueOnce({ rows: [{ id: VIDEO_JOB_ID }], rowCount: 1 }) // INSERT video_jobs RETURNING id
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPDATE video_jobs SET bullmq_job_id

    const res = await studioCompletePost(
      new NextRequest(`http://localhost:3000/api/studio/projects/${PROJECT_ID}/uploads/complete`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assetId: ASSET_ID,
          lessonId: LESSON_ID,
          durationSec: 48,
          totalSizeBytes: 123456,
          edl: { trimStartSec: 1, trimEndSec: 40 },
        }),
      }),
      { params: Promise.resolve({ projectId: PROJECT_ID }) }
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; videoJobId: string };
    expect(json.videoJobId).toBe(VIDEO_JOB_ID);

    expect(mockVideoQueueAdd).toHaveBeenCalledWith("render-edl", {
      videoAssetId: ASSET_ID,
      videoJobId: VIDEO_JOB_ID,
      edl: { trimStartSec: 1, trimEndSec: 40 },
    });

    const bullmqUpdate = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("UPDATE video_jobs SET bullmq_job_id")
    );
    expect(bullmqUpdate?.[1]).toEqual([VIDEO_JOB_ID, "bull-job-999"]);

    const assetMetricsUpdate = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("SET total_size_bytes = COALESCE($2, total_size_bytes)")
    );
    expect(assetMetricsUpdate?.[1]?.slice(0, 3)).toEqual([ASSET_ID, 123456, 48]);
  });

  it("teach/courses/[id]/upload classifies .mp4 with application/octet-stream as video (not resource)", async () => {
    mockRequireApiAuth.mockResolvedValueOnce({
      user: {
        id: TEACHER_ID,
        email: "teacher@frateli.edu",
        fullName: "Teacher",
        role: "teacher",
        status: "active",
        preferredLocale: "es",
        videoEditorEnabled: false,
        storageQuotaBytes: 10_000_000,
      },
    });
    mockCanManageCourse.mockResolvedValueOnce(true);
    mockLessonBelongsToCourse.mockResolvedValueOnce(true);
    mockPutObject.mockResolvedValueOnce({
      key: `media/uploads/${COURSE_ID}/lecture.mp4`,
      driver: "local",
      sizeBytes: 2048,
    });
    mockVideoQueueAdd.mockResolvedValueOnce({ id: "bull-vid-1" });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ used_bytes: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: ASSET_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: VIDEO_JOB_ID }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const form = new FormData();
    const mp4File = new File([new Uint8Array(2048)], "lecture.mp4", {
      type: "application/octet-stream",
    });
    form.set("file", mp4File);
    form.set("lessonId", LESSON_ID);

    const res = await teachUploadPost(
      new NextRequest(`http://localhost:3000/api/teach/courses/${COURSE_ID}/upload`, {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({ id: COURSE_ID }) }
    );

    expect(res.status).toBe(201);
    const json = (await res.json()) as { kind: string; videoAssetId: string; videoJobId: string };
    expect(json.kind).toBe("video");
    expect(json.videoAssetId).toBe(ASSET_ID);
    expect(json.videoJobId).toBe(VIDEO_JOB_ID);
    expect(mockPutObject).toHaveBeenCalledWith(
      expect.stringContaining("lecture.mp4"),
      expect.any(Buffer),
      "video/mp4"
    );
  });

  it("worker processVideoJob updates video_assets.storage_driver and scopes video_jobs updates by videoJobId", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: ASSET_ID,
            project_id: PROJECT_ID,
            storage_driver: "local",
            raw_object_key: `raw/${PROJECT_ID}/${ASSET_ID}.webm`,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValue({ rows: [], rowCount: 1 });
    mockGetObjectBuffer.mockResolvedValueOnce(Buffer.from("not-a-valid-video-triggers-fallback"));

    await processVideoJob(ASSET_ID, undefined, VIDEO_JOB_ID);

    const assetFinalUpdate = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("SET storage_driver = $6")
    );
    expect(assetFinalUpdate).toBeDefined();
    expect(assetFinalUpdate?.[1]?.[5]).toBe("local");

    const scopedComplete = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("SET status = 'completed'")
    );
    expect(String(scopedComplete?.[0])).toContain("WHERE id = $1");
    expect(scopedComplete?.[1]).toEqual([VIDEO_JOB_ID]);
  });

  it("POST /api/admin/video-jobs handles retry (stores bullmq_job_id) and cancel (removes BullMQ job)", async () => {
    mockRequireApiRole.mockResolvedValue({
      user: {
        id: ADMIN_ID,
        email: "admin@frateli.edu",
        fullName: "Admin",
        role: "superadmin",
        status: "active",
        preferredLocale: "es",
        videoEditorEnabled: true,
        storageQuotaBytes: 0,
      },
    });

    // 1. Retry
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: VIDEO_JOB_ID, video_asset_id: ASSET_ID, job_type: "render_edl", edl_json: {} }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    mockVideoQueueAdd.mockResolvedValueOnce({ id: "retry-bull-42" });

    const retryRes = await adminVideoJobsPost(
      new NextRequest("http://localhost:3000/api/admin/video-jobs", {
        method: "POST",
        body: JSON.stringify({ action: "retry", jobId: VIDEO_JOB_ID }),
      })
    );
    expect(retryRes.status).toBe(200);
    expect(await retryRes.json()).toEqual({ ok: true, bullmqJobId: "retry-bull-42" });

    // 2. Cancel
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: VIDEO_JOB_ID, bullmq_job_id: "retry-bull-42" }],
      rowCount: 1,
    });
    mockVideoQueueGetJob.mockResolvedValueOnce({ remove: mockJobRemove });

    const cancelRes = await adminVideoJobsPost(
      new NextRequest("http://localhost:3000/api/admin/video-jobs", {
        method: "POST",
        body: JSON.stringify({ action: "cancel", jobId: VIDEO_JOB_ID }),
      })
    );
    expect(cancelRes.status).toBe(200);
    expect(mockVideoQueueGetJob).toHaveBeenCalledWith("retry-bull-42");
    expect(mockJobRemove).toHaveBeenCalledTimes(1);
  });
});

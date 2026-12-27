// src/routes/LogRoutes.ts
import express from "express";
import {
  addLogs,
  getApplicationLogs,
  getPackageLogs,
} from "../controllers/LogController";
import { healthCheck } from "../controllers/HealthCheckController";
import { getUserRouteActivity } from "../controllers/LogQueryController";
import {
  getPageAnalytics,
  getRouteAnalyticsTable,
} from "../controllers/AnalyticsController";
import {
  trackPreviewVisit,
  getVisitsByBlog,
  getTopRedirectUrls,
  getPlatformBreakdown,
  getVisitorIps,
  getAllArticlesAnalytics,
} from "../controllers/PreviewVisitController";
import verifyRequestToken from "../middlewares/verifyRequestToken";
import requireLogReader from "../middlewares/requireLogReader";
import verifyArticleTrackingRequest from "../middlewares/verifyArticleTrackingRequest";

const router = express.Router();

// Basic log routes
router.post("/logger", addLogs);
router.get("/check", healthCheck);
router.get("/package-logs", requireLogReader("own"), getPackageLogs);
router.get("/application-logs", requireLogReader("own"), getApplicationLogs);

// Route / page analytics
router.get("/analytics/activity", requireLogReader("own"), getUserRouteActivity);
router.get("/analytics/page", requireLogReader("admin"), getPageAnalytics);
router.post("/analytics/page", requireLogReader("admin"), getPageAnalytics);
router.post("/analytics/routes-table", requireLogReader("admin"), getRouteAnalyticsTable);

// Preview-visit routes
router.post(
  "/preview-visit/track",
  verifyArticleTrackingRequest,
  trackPreviewVisit,
);

//comprehensive analytics across ALL articles
router.get(
  "/preview-visit/articles",
  verifyRequestToken,
  getAllArticlesAnalytics,
);

// Per-blog analytics (enhanced – now returns full breakdown)
router.get("/preview-visit/by-blog", verifyRequestToken, getVisitsByBlog);

// Existing helpers
router.get(
  "/preview-visit/top-redirects",
  verifyRequestToken,
  getTopRedirectUrls,
);
router.get(
  "/preview-visit/platforms",
  verifyRequestToken,
  getPlatformBreakdown,
);
router.get("/preview-visit/visitor-ips", verifyRequestToken, getVisitorIps);

export default router;

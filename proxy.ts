import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Protect only the dashboard and its sub-paths
const isProtectedRoute = createRouteMatcher([
  "/dashboard",
  "/dashboard/(.*)"
]);
export default clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    await auth.protect();
  }
});
export const config = {
  matcher: [
    // Skip Next.js internals and static files.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Required: runs Clerk middleware on API routes so auth() works inside route handlers. Do not remove.
    '/(api|trpc)(.*)',
  ],
};
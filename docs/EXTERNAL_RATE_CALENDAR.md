# Imported nightly rate calendars

A service account with the `rateplans.import` permission can submit a complete ordered snapshot to `PUT /api/v1/rate-plans/{id}/import-calendar?propertyId={propertyId}`. Use a property-scoped token. Set `preview: true` to validate and inspect the planned changes. Submit the same body with `preview: false` to apply the snapshot.

The body contains a stable `source` identifier, the target `roomTypeId`, three-letter `currency`, a timezone-qualified `refreshedAt`, and 1–366 consecutive `nights`. Each night requires `date` (YYYY-MM-DD), positive two-decimal `price`, integer `minStay`, and boolean `closedToArrival` and `closedToDeparture`. The current endpoint supports active, direct booking engine BAR plans with no occupancy, length-of-stay or guest-count pricing adjustments.

The import locks the plan, rejects competing ownership or manual overlaps, and writes changes and an audit record in a single transaction. Newer revisions can change individual nights. A moving window can retire expired overrides and extend its end. Staff may enter restrictions outside the owned window. Existing inventory and reservations keep using their ordinary HAIP paths.

To disconnect, stop the feed, then call `DELETE /api/v1/rate-plans/{id}/import-calendar/{source}?propertyId={propertyId}` with `rateplans.manage`. This removes the source's nightly overrides and restores the underlying plan.

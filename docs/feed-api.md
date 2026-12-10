# OpenSeeker Feed API

The contract between the app (`src/lib/sources/feed.ts`) and the Feed server. Base URL: `https://openseeker.app/api/feed`
(override with `OPENSEEKER_FEED_URL`). Every request sends `Authorization: Bearer <key>`.

## `GET /v1/status`

Checks a key. `200` with the pass:

```json
{ "plan": "5,000 jobs", "expiresAt": "2027-12-10T00:00:00Z", "used": 1240, "limit": 5000 }
```

`401`: unknown key. `402`: expired key.

## `POST /v1/search`

```json
{
  "search": {
    "titles": ["data analyst"], "excludeTitles": ["intern"], "mustMention": ["SQL"], "excludeMentions": [],
    "workplace": ["remote", "hybrid"], "country": "US", "locations": [], "employment": ["full_time"], "maxAgeDays": 30
  },
  "limit": 40,
  "preview": false
}
```

- `titles`: a job matches when its title contains all the words of one entry.
- `preview: true`: return `available` and a sample of jobs; nothing is counted against the pass.
- Jobs already returned to this key are never returned (or counted) again.

Response:

```json
{
  "jobs": [{
    "externalId": "feed:123", "title": "Senior Data Analyst", "description": "…",
    "company": { "name": "Acme", "domain": "acme.com", "isAgency": false },
    "location": "Austin, TX", "workplace": "hybrid", "employment": ["full_time"],
    "salaryMin": 110000, "salaryMax": 130000, "salaryCurrency": "USD",
    "url": "https://…", "applyUrl": "https://…", "easyApply": false, "postedAt": "2026-12-09T10:00:00Z"
  }],
  "available": 312,
  "usage": { "plan": "5,000 jobs", "expiresAt": "2027-12-10T00:00:00Z", "used": 1280, "limit": 5000 }
}
```

Errors: `401` or `402` mean an invalid key, an expired pack or a pack whose jobs are all used (the app falls back to the free company boards). Anything else is shown to the user as `Feed: HTTP <status>`.

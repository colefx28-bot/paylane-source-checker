# Source & Quote Checker

Paste an article or an AI answer. Find out which links are dead and which quotes are not on the page they cite.

AI writing tools invent sources and misquote real ones. This opens every cited page, web or PDF, and looks for the exact words.

## What you get

One row for each link and each quote:

| Status | Meaning |
|---|---|
| `works` | The link opens. |
| `broken` | The page or the whole website does not exist. |
| `confirmed` | The quoted words are on the page. |
| `not_found` | The page opens, but the quote is not in its text. |
| `unclear` | We could not tell: the site blocked us, timed out, or needs JavaScript. **You are not charged for these.** |

Each row also has the reason, the HTTP status, the final address after redirects, and when it was checked.

## How to use it

Give it any of these:

- **Article addresses.** It reads the main text and skips menus and links to the same site.
- **Pasted text.** Plain text, Markdown or HTML that is not online yet.
- **Your own list** of `{ "url", "quote" }` pairs.

It works from the Apify API, on a schedule, and as a tool for AI agents.

```json
{ "sources": [{ "url": "https://example.com/", "quote": "This domain is for use in" }] }
```

## What it cannot do

- A confirmed quote proves the words are on the page, not that the page is right.
- `not_found` means the words were not in the text we could read. Look before you accuse anyone.
- It does not judge claims that are written without quotation marks.
- A quote is only checked against links in the same paragraph.

Made by Low Level Logic Labs, the company behind Paylane. Questions: Cole@pay-lane.com

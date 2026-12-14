import { revalidatePath } from "next/cache";
import { Card, Icon } from "@/components/ui";
import { answerOffer, type feedOffer } from "@/lib/services/offer";
import { me } from "./_lib";

async function noThanks() {
  "use server";
  await me();
  await answerOffer("no");
  revalidatePath("/");
}

const n = (v: number) => v.toLocaleString("en-US");

/** What the Feed has for the user's searches, next to what the free boards hold. "No thanks" removes it for good. */
export function FeedOffer({ offer }: { offer: NonNullable<Awaited<ReturnType<typeof feedOffer>>> }) {
  return (
    <Card title="More jobs for your searches" icon="Rss" className="mb-5" action={<form action={noThanks}><button className="text-xs text-muted hover:text-ink">No thanks</button></form>}>
      <ul className="space-y-4">
        {offer.searches.slice(0, 3).map((s) => (
          <li key={s.search}>
            <p className="text-sm"><span className="font-medium">{s.search}</span>: the free boards have <b className="num">{n(s.freeBoards)}</b>, the Feed has <b className="num text-accent">{n(s.feed)}</b> from the last {s.postedWithinDays} days.</p>
            {s.examples.length > 0 && (
              <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs text-muted sm:grid-cols-2">
                {s.examples.slice(0, 4).map((j, i) => (
                  <li key={i} className="truncate"><span className="text-ink">{j.title}</span>{[j.location, j.salary].filter(Boolean).map((x) => ` · ${x}`).join("")}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <a href={offer.link} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm"><Icon name="ExternalLink" size={14} />See the Feed</a>
        <span className="text-xs text-muted">Optional, from $39. One payment, no subscription.</span>
      </div>
    </Card>
  );
}

import { Tags, X } from "lucide-react";
import { deletePartsTag } from "@/app/actions";
import { EmptyState } from "@/components/ui";
import type { PartsTags, Question } from "@/lib/types";

/**
 * `deletePartsTag` takes `(_prev, formData)` (the shape `useActionState` needs), so a plain
 * `<form action>` — which calls with just `formData` — needs this thin wrapper. It's its own
 * inline Server Action; the action it calls already revalidates "/settings", so a plain
 * full-page form submit is all that's needed to refresh the list afterward. No client JS or
 * ActionForm pending-state ceremony is warranted for something this small.
 */
async function removePartsTag(formData: FormData): Promise<void> {
  "use server";
  await deletePartsTag(null, formData);
}

/** Lets an admin prune the accumulated "parts" tag vocabulary. */
export function PartsTagsFields({ partsTags, questions }: { partsTags: PartsTags; questions: Question[] }) {
  const linkedQuestionIds = Object.keys(partsTags).filter(
    (id) => Object.values(partsTags[id]).some((tags) => tags.length > 0),
  );

  if (linkedQuestionIds.length === 0) {
    return (
      <EmptyState
        icon={Tags}
        title="No parts logged yet"
        description="Tags will show up here once the parts field is used on a report."
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {linkedQuestionIds.map((linkedQuestionId) => {
        const question = questions.find((q) => q.id === linkedQuestionId);
        const questionLabel = question?.label ?? "Deleted question";
        const values = Object.keys(partsTags[linkedQuestionId]).filter(
          (value) => partsTags[linkedQuestionId][value].length > 0,
        );
        return (
          <div key={linkedQuestionId}>
            <h3 className="text-[13px] font-medium text-ink">{questionLabel}</h3>
            <div className="mt-2 flex flex-col gap-3">
              {values.map((value) => (
                <div key={value}>
                  <p className="text-[13px] text-ink-2">{value}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {partsTags[linkedQuestionId][value].map((tag) => (
                      <form
                        key={tag}
                        action={removePartsTag}
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-accent-soft pl-2.5 pr-1 text-sm text-accent-ink"
                      >
                        <input type="hidden" name="linkedQuestionId" value={linkedQuestionId} />
                        <input type="hidden" name="value" value={value} />
                        <input type="hidden" name="tag" value={tag} />
                        {tag}
                        <button
                          type="submit"
                          aria-label={`Remove "${tag}" from ${questionLabel}`}
                          className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <X className="size-3" aria-hidden />
                        </button>
                      </form>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

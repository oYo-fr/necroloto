import type { WikiCandidate } from "../../src/shared/api";
import { Avatar, thumbnail } from "./avatar";

/** Wikipedia articles matching a name, to choose from: picture, title and description. */
export function WikiCandidates(props: { results: WikiCandidate[]; busy: boolean; onChoose(r: WikiCandidate): void }) {
  return (
    <ul class="candidates">
      {props.results.map((r) => (
        <li key={r.url}>
          <button type="button" disabled={props.busy} onClick={() => props.onChoose(r)}>
            {r.image ? (
              <div class="avatar small">
                <img src={thumbnail(r.image, 120)} alt="" loading="lazy" />
              </div>
            ) : (
              <div class="small-avatar">
                <Avatar name={r.title} image={null} />
              </div>
            )}
            <span>
              <b>{r.title}</b>
              {r.description && <small>{r.description}</small>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

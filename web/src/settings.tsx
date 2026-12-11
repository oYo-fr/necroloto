import { useState } from "preact/hooks";
import { api, errorMessage } from "./api";

/**
 * Opened by the « Paramètres » entry of Telegram's ⋮ menu. Its refresh button runs the
 * death check now (deaths, Wikidata ids, pictures), then `onChecked` reloads the game.
 */
export function SettingsDialog(props: {
  onChecked(): Promise<void>;
  /** Finished games, newest first, whose review can be watched again. */
  reviewYears: number[];
  onReview(year: number): void;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setResult(null);
    try {
      const { ran, deaths } = await api.check();
      await props.onChecked();
      setResult(
        !ran
          ? "Déjà vérifié il y a moins d'une minute."
          : deaths === 0
            ? "Vérifié : aucun décès à annoncer."
            : `Vérifié : ${deaths} décès annoncé${deaths > 1 ? "s" : ""}.`,
      );
    } catch (err) {
      setResult(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="popup-overlay" onClick={props.onClose}>
      <div class="popup notice" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="candle" aria-hidden="true">
          ⚙️
        </div>
        <h2>Paramètres</h2>
        <p class="hint">
          Le bot vérifie les décès sur Wikidata tous les quarts d'heure. Pour ne pas attendre, lancez la vérification
          maintenant.
        </p>
        <button class="primary" disabled={busy} onClick={refresh}>
          {busy ? "Vérification…" : "🔄 Vérifier maintenant"}
        </button>
        {result && <p class="settings-result">{result}</p>}
        {props.reviewYears.length > 0 && (
          <div class="settings-reviews">
            <p class="hint">Revoir le bilan d'une année :</p>
            <div class="row center">
              {props.reviewYears.map((y) => (
                <button key={y} class="chip" onClick={() => props.onReview(y)}>
                  📼 {y}
                </button>
              ))}
            </div>
          </div>
        )}
        <button class="link close" onClick={props.onClose}>
          Fermer
        </button>
      </div>
    </div>
  );
}

import filter from "@vscode/codicons/src/icons/filter.svg?raw";
import arrowDown from "@vscode/codicons/src/icons/arrow-down.svg?raw";

/**
 * Icons from VS Code's Codicons (https://github.com/microsoft/vscode-codicons, CC BY 4.0,
 * © Microsoft), bundled with the app. They take the text color.
 */
const ICONS = { filter, sort: arrowDown };

export function Codicon(props: { name: keyof typeof ICONS; label: string }) {
  return (
    <span
      class="codicon"
      role="img"
      aria-label={props.label}
      title={props.label}
      dangerouslySetInnerHTML={{ __html: ICONS[props.name] }}
    />
  );
}

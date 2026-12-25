// The shell brings its own look: the host page supplies only fonts.
import "@fungi.computer/parakeet/styles.css";
// The built file reads the same sheet: dist/ and src/ are shipped side by side.
import "../src/shell.css";

export { mountShell } from "./shell.js";

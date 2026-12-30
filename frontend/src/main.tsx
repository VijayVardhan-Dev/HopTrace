import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Official Google Material 3 Expressive design tokens (color, elevation, motion, shape, space, typescale)
import "@material/web/labs/gb/styles/m3.css";

// Official Google Material 3 typescale classes (.md-typescale-*)
import { styles as typescaleStyles } from "@material/web/typography/md-typescale-styles.js";

// Official 2026 Google M3 Expressive components (@material/web/labs/gb/)
import "@material/web/labs/gb/components/badge/md-gb-badge.js";
import "@material/web/labs/gb/components/button/md-gb-button.js";
import "@material/web/labs/gb/components/card/md-gb-card.js";
import "@material/web/labs/gb/components/divider/md-gb-divider.js";
import "@material/web/labs/gb/components/iconbutton/md-gb-icon-button.js";
import "@material/web/labs/gb/components/list/md-gb-list.js";
import "@material/web/labs/gb/components/list/md-gb-list-item.js";
import "@material/web/labs/gb/components/menu/md-gb-menu.js";
import "@material/web/labs/gb/components/menu/md-gb-menu-group.js";
import "@material/web/labs/gb/components/menu/md-gb-menu-item.js";
import "@material/web/labs/gb/components/splitbutton/md-gb-split-button.js";
import "@material/web/labs/gb/styles/icon/md-gb-icon.js";

// Official companion @material/web elements for dialog & text field
import "@material/web/dialog/dialog.js";
import "@material/web/divider/divider.js";
import "@material/web/icon/icon.js";
import "@material/web/textfield/outlined-text-field.js";

// M3 Expressive layout, spring motion tokens, emphasized typography & surface hierarchy
import "./expressive.css";

import App from "./App.tsx";

if (typescaleStyles.styleSheet) {
  document.adoptedStyleSheets.push(typescaleStyles.styleSheet);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

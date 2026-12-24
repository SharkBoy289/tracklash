import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Phone } from "./Phone.tsx";
import { catchShare } from "./share.ts";
import { Tv } from "./Tv.tsx";
import "./styles.css";
import "./online.css";

catchShare();
const isTv = /^\/tv\/?$/.test(location.pathname);
createRoot(document.getElementById("root")!).render(<StrictMode>{isTv ? <Tv /> : <Phone />}</StrictMode>);

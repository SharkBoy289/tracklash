import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Demo } from "./Demo.tsx";
import { Phone } from "./Phone.tsx";
import { catchShare } from "./share.ts";
import { Tv } from "./Tv.tsx";
import "./styles.css";
import "./online.css";

catchShare();
const page = location.pathname.replace(/\/$/, "");
createRoot(document.getElementById("root")!).render(<StrictMode>{page === "/tv" ? <Tv /> : page === "/demo" ? <Demo /> : <Phone />}</StrictMode>);

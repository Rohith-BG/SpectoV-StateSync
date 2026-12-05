import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import { HttpAuthApi, HttpWorkspaceApi } from "./services/httpApiClient";
import { IndexedDbLocalStore, LocalAuthStorage } from "./services/localStore";
import "./index.css";

registerSW({ immediate: true });

const authStorage = new LocalAuthStorage();
const localStore = new IndexedDbLocalStore();
const authApi = new HttpAuthApi();
const workspaceApi = new HttpWorkspaceApi(authStorage);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App
      authApi={authApi}
      workspaceApi={workspaceApi}
      authStorage={authStorage}
      localStore={localStore}
    />
  </StrictMode>,
);

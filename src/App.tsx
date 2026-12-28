import { CdsSsoCallbackPage } from "@/components/atomic-crm/login/CdsSsoCallbackPage";
import { CRM } from "@/components/atomic-crm/root/CRM";

/**
 * Application entry point
 */
const App = () => {
  const pathname =
    typeof window !== "undefined" ? window.location.pathname : "/";

  if (pathname === "/cds-sso") {
    return <CdsSsoCallbackPage mode="callback" />;
  }

  if (pathname === "/cds-login") {
    return <CdsSsoCallbackPage mode="login" />;
  }

  return <CRM />;
};

export default App;

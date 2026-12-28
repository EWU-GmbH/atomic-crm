import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import defaultDarkModeLogo from "../root/logos/ewu_logo_dark.png";
import { completeCdsSsoCallback, startCdsSsoLogin } from "./cdsSso";

export function CdsSsoCallbackPage({ mode }: { mode: "login" | "callback" }) {
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    if (mode === "login") {
      startCdsSsoLogin("#/").catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Weiterleitung zum CDS fehlgeschlagen.",
        );
      });
      return;
    }

    const search = window.location.search;
    // Code sofort aus der Adresszeile entfernen
    window.history.replaceState({}, document.title, "/cds-sso");

    completeCdsSsoCallback(search)
      .then(({ returnHash }) => {
        window.location.replace(`/${returnHash || "#/"}`);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Anmeldung über CDS fehlgeschlagen.",
        );
      });
  }, [mode]);

  const handleRetry = () => {
    setRetrying(true);
    setError(null);
    startCdsSsoLogin("#/").catch((err) => {
      setRetrying(false);
      setError(
        err instanceof Error
          ? err.message
          : "Weiterleitung zum CDS fehlgeschlagen.",
      );
    });
  };

  return (
    <div className="min-h-screen flex">
      <div className="relative grid w-full lg:grid-cols-2">
        <div className="relative hidden h-full flex-col bg-muted p-10 text-white dark:border-r lg:flex">
          <div className="absolute inset-0 bg-zinc-900" />
          <div className="relative z-20 flex items-center text-lg font-medium">
            <img
              className="h-6 mr-2"
              src={defaultDarkModeLogo}
              alt="EWU AtomicCRM"
            />
            EWU AtomicCRM
          </div>
        </div>
        <div className="flex flex-col justify-center w-full p-4 lg:p-8">
          <div className="w-full space-y-6 lg:mx-auto lg:w-[380px] text-center">
            {!error ? (
              <div className="space-y-4">
                <div className="flex justify-center">
                  <Spinner className="size-6" />
                </div>
                <h1 className="text-xl font-semibold tracking-tight">
                  {mode === "login"
                    ? "Weiterleitung zum CDS…"
                    : "Anmeldung über CDS wird abgeschlossen…"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  Bitte einen Moment Geduld.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <h1 className="text-xl font-semibold tracking-tight">
                  CDS-Anmeldung nicht möglich
                </h1>
                <p className="text-sm text-destructive">{error}</p>
                <div className="flex flex-col gap-2 pt-2">
                  <Button
                    type="button"
                    onClick={handleRetry}
                    disabled={retrying}
                    className="w-full cursor-pointer"
                  >
                    Erneut mit CDS anmelden
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => window.location.replace("/#/login")}
                    className="w-full cursor-pointer"
                  >
                    Zurück zur Anmeldeseite
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

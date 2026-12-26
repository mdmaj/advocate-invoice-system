import { useCallback, useEffect, useState } from "react";
import type { AuthStatus } from "@advocatedesk/shared";
import { errorMessage, getApi, getWebWorkspaceMode } from "./services/api";
import CloudSetupScreen from "./components/auth/CloudSetupScreen";
import { ToastProvider } from "./components/ui/Toast";
import { Button } from "./components/ui/Button";
import { LoadingState } from "./components/ui/Feedback";
import {
  NavigationProvider,
  useNavigation,
} from "./components/layout/navigation";
import AppShell from "./components/layout/AppShell";
import LockScreen from "./components/layout/LockScreen";
import LoginScreen, {
  FirebaseAuthErrorScreen,
  FirebaseSetupScreen,
} from "./components/auth/LoginScreen";
import { useFirebaseAuth } from "./auth/FirebaseAuthContext";
import DashboardPage from "./features/dashboard/DashboardPage";
import AdvocatesPage from "./features/advocates/AdvocatesPage";
import AdvocateDetailsPage from "./features/advocates/AdvocateDetailsPage";
import CompaniesPage from "./features/companies/CompaniesPage";
import CompanyDetailsPage from "./features/companies/CompanyDetailsPage";
import InvoicesPage from "./features/invoices/InvoicesPage";
import InvoiceGeneratorPage from "./features/invoices/InvoiceGeneratorPage";
import InvoicePreviewPage from "./features/invoices/InvoicePreviewPage";
import ExpensesPage from "./features/expenses/ExpensesPage";
import ReportsPage from "./features/invoices/reports/ReportsPage";
import SettingsPage from "./features/settings/SettingsPage";
import HelpPage from "./features/help/HelpPage";

function AppRoot() {
  const navigation = useNavigation();
  const { page } = navigation;
  const firebaseAuth = useFirebaseAuth();
  const {
    status: firebaseStatus,
    user: firebaseUser,
    error: firebaseError,
    retry: retryFirebase,
    missingEnvVars: missingFirebaseEnvVars,
  } = firebaseAuth;
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadAuth = useCallback(async () => {
    setAuthError(null);
    try {
      setAuth(await getApi().auth.status());
    } catch (err) {
      setAuthError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    if (firebaseStatus !== "authenticated") {
      setAuth(null);
      setAuthError(null);
      return;
    }
    void loadAuth();
  }, [firebaseStatus, firebaseUser?.uid, loadAuth]);

  const handleLock = useCallback(async () => {
    try {
      const status = await getApi().auth.lock();
      setAuth(status);
    } catch {
      // If locking fails the workspace stays as it is.
    }
  }, []);

  if (getWebWorkspaceMode() === "cloud-blocked") {
    return <CloudSetupScreen onRetry={() => window.location.reload()} />;
  }

  if (firebaseStatus === "unconfigured") {
    return (
      <FirebaseSetupScreen
        missingEnvVars={missingFirebaseEnvVars}
        onRetry={retryFirebase}
      />
    );
  }

  if (firebaseStatus === "error") {
    return (
      <FirebaseAuthErrorScreen
        message={firebaseError ?? "Sign-in could not be verified. Please try again."}
        onRetry={retryFirebase}
      />
    );
  }

  if (firebaseStatus === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <LoadingState label="Checking sign-in…" />
      </div>
    );
  }

  if (firebaseStatus === "unauthenticated") {
    return <LoginScreen />;
  }

  if (authError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">
            AdvocateDesk could not start
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {authError}
          </p>
          <Button className="mt-5" onClick={() => void loadAuth()}>
            Try Again
          </Button>
        </div>
      </div>
    );
  }

  if (!auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <LoadingState label="Opening AdvocateDesk…" />
      </div>
    );
  }

  if (auth.locked) {
    return (
      <LockScreen status={auth} onUnlocked={(status) => setAuth(status)} />
    );
  }

  let content: React.ReactNode;
  switch (page.name) {
    case "advocates":
      content = (
        <AdvocatesPage
          key={page.openAdd ? "add" : "list"}
          initialCreateOpen={page.openAdd}
        />
      );
      break;
    case "advocate-details":
      content =
        page.advocateId !== undefined ? (
          <AdvocateDetailsPage
            key={page.advocateId}
            advocateId={page.advocateId}
          />
        ) : (
          <AdvocatesPage />
        );
      break;
    case "companies":
      content = (
        <CompaniesPage
          key={page.openAdd ? "add" : "list"}
          initialCreateOpen={page.openAdd}
        />
      );
      break;
    case "company-details":
      content =
        page.companyId !== undefined ? (
          <CompanyDetailsPage key={page.companyId} companyId={page.companyId} />
        ) : (
          <CompaniesPage />
        );
      break;
    case "invoices":
      content = (
        <InvoicesPage
          key={JSON.stringify(page.invoiceFilters ?? {})}
          initialFilters={page.invoiceFilters}
        />
      );
      break;
    case "invoice-generator":
      content = (
        <InvoiceGeneratorPage
          key={`${page.invoiceId ?? "new"}-${page.prefill?.advocateId ?? ""}-${page.prefill?.companyId ?? ""}`}
          invoiceId={page.invoiceId}
          prefill={page.prefill}
        />
      );
      break;
    case "invoice-preview":
      content =
        page.invoiceId !== undefined ? (
          <InvoicePreviewPage key={page.invoiceId} invoiceId={page.invoiceId} />
        ) : (
          <InvoicesPage initialFilters={page.invoiceFilters} />
        );
      break;
    case "expenses":
      content = <ExpensesPage />;
      break;
    case "reports":
      content = (
        <ReportsPage
          key={page.reportType ?? "advocate-billing"}
          initialType={page.reportType}
        />
      );
      break;
    case "settings":
      content = (
        <SettingsPage
          key={page.settingsSection ?? "general"}
          initialSection={page.settingsSection}
          onAuthChanged={(status) => setAuth(status)}
          onLock={() => void handleLock()}
        />
      );
      break;
    case "help":
      content = <HelpPage />;
      break;
    case "dashboard":
    default:
      content = <DashboardPage />;
      break;
  }

  return (
    <AppShell authStatus={auth} onLock={() => void handleLock()}>
      {content}
    </AppShell>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <NavigationProvider>
        <AppRoot />
      </NavigationProvider>
    </ToastProvider>
  );
}

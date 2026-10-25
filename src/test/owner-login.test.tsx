import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { signIn, navigate } = vi.hoisted(() => ({ signIn: vi.fn(), navigate: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithPassword: signIn } } }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
}));
import { AuthPage } from "@/components/auth-page";

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

function submit() {
  render(<AuthPage />);
  fireEvent.change(screen.getByLabelText("E-mail ou usuário"), { target: { value: "owner@example.com" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

describe("owner login", () => {
  it("signs in a real email account and navigates to galleries", async () => {
    signIn.mockResolvedValue({ error: null });
    submit();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/dashboard", replace: true }));
    expect(signIn).toHaveBeenCalledWith({ email: "owner@example.com", password: "test-password" });
  });

  it("allows retry after a rejected network request without navigating", async () => {
    signIn.mockRejectedValue(new Error("network failed"));
    submit();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
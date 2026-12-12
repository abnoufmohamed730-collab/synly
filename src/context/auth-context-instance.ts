import { createContext, useContext } from "react";
import type { AppMode, AuthContextType, RegisterData, Role, User } from "./auth-types";

export type { AppMode, AuthContextType, RegisterData, Role, User };

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}

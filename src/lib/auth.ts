import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { UserRole } from "@prisma/client";
import { prisma } from "./prisma";

export const TOKEN_COOKIE_NAME = "kot_pos_token";

export interface SessionPayload {
  userId: string;
  username: string;
  name: string;
  role: UserRole;
}

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET || "kot-pos-dev-fallback-secret-key-min-32-chars";
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("16h")
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (
      typeof payload.userId === "string" &&
      typeof payload.username === "string" &&
      typeof payload.name === "string" &&
      typeof payload.role === "string"
    ) {
      return {
        userId: payload.userId,
        username: payload.username,
        name: payload.name,
        role: payload.role as UserRole,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getSession(
  request?: NextRequest
): Promise<SessionPayload | null> {
  let token: string | undefined;

  if (request) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    } else {
      token = request.cookies.get(TOKEN_COOKIE_NAME)?.value;
    }
  } else {
    const cookieStore = await cookies();
    token = cookieStore.get(TOKEN_COOKIE_NAME)?.value;
  }

  if (!token) return null;
  return verifySessionToken(token);
}

export async function requireAuth(
  request: NextRequest,
  allowedRoles?: UserRole[]
): Promise<
  | { session: SessionPayload; error: null }
  | { session: null; error: NextResponse }
> {
  const session = await getSession(request);
  if (!session) {
    return {
      session: null,
      error: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return {
      session: null,
      error: NextResponse.json(
        { error: `Forbidden: requires role ${allowedRoles.join(" or ")}` },
        { status: 403 }
      ),
    };
  }

  return { session, error: null };
}

/**
 * Verifies a 4-digit Manager or Owner PIN for sensitive POS overrides
 * (KOT void, bill discount, or cash payout approval).
 */
export async function verifyManagerOrOwnerPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) return null;

  const approvers = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: [UserRole.MANAGER, UserRole.OWNER] },
    },
  });

  for (const user of approvers) {
    const match = await bcrypt.compare(pin, user.pinHash);
    if (match) {
      return {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
      };
    }
  }

  return null;
}

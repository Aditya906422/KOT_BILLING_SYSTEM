import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { signSessionToken, TOKEN_COOKIE_NAME } from "@/lib/auth";

const loginSchema = z.object({
  username: z.string().min(1),
  pin: z.string().regex(/^\d{4}$/, "PIN must be 4 digits"),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials" },
        { status: 400 }
      );
    }

    const { username, pin } = parsed.data;
    const user = await prisma.user.findUnique({
      where: { username: username.toLowerCase().trim() },
    });

    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: "Invalid username or inactive account" },
        { status: 401 }
      );
    }

    const pinValid = await bcrypt.compare(pin, user.pinHash);
    if (!pinValid) {
      return NextResponse.json({ error: "Invalid 4-digit PIN" }, { status: 401 });
    }

    const sessionPayload = {
      userId: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
    };

    const token = await signSessionToken(sessionPayload);

    const response = NextResponse.json({
      user: sessionPayload,
    });

    response.cookies.set(TOKEN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 16,
    });

    return response;
  } catch (err) {
    console.error("Login error:", err);
    const msg =
      err instanceof Error &&
      (err.message.includes("Can't reach database server") ||
        err.message.includes("ECONNREFUSED"))
        ? "Database unreachable (localhost:5432). Start PostgreSQL and run db push + seed."
        : "Login failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

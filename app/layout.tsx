import type { ReactNode } from "react";

export const metadata = {
  title: "Night-Shift Handover",
  description: "Morning handover for hotel night shifts",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

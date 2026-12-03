"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeBox({ value, size = 144, label }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    if (!value) return;
    QRCode.toDataURL(value, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-[11px] text-slate-400"
      >
        Memuat QR...
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-1.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={dataUrl}
        alt={label ?? "Kode QR lacak status cucian"}
        width={size}
        height={size}
        className="rounded-xl border border-slate-200 bg-white p-1"
      />
      {label && <p className="text-[11px] text-slate-500 text-center">{label}</p>}
    </div>
  );
}

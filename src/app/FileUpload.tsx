import {useCallback, useEffect, useRef, useState} from "react";
import {useDropzone} from "react-dropzone";
import {cn} from "@/lib/utils.ts";
import {
    Card,
    CardHeader,
    CardTitle,
    CardContent,
    CardFooter,
} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogFooter,
    AlertDialogTitle,
    AlertDialogCancel
} from "@/components/ui/alert-dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
    UploadCloud,
    X,
    Signature,
    CheckCircle,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    AlertTriangle
} from "lucide-react";
import {
    PDFDocument,
    StandardFonts,
    PDFFont, PDFImage,
    PDFName, PDFNumber, PDFHexString, PDFArray, PDFDict, PDFString, PDFRef
} from "pdf-lib-incremental-save";
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";

import {signPdf} from "@/app/sign.ts";
import {constructByteRangeOfZero} from "@/app/numbers.js"

import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";

import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {checkPin} from "@/utils/pin/checkPin.ts";
import {useAuthStore} from "@/utils/zustandStores/useAuthStore.ts";
import { useCertStore } from "@/utils/zustandStores/useCertStore.ts";
import {rsaOaepEncryptToBase64} from "@/utils/encryptRsaoaep.ts";
import {Accordion, AccordionContent, AccordionItem, AccordionTrigger} from "@radix-ui/react-accordion";
import {verifyMultiplePdfs} from "@/utils/verifySignature/verifyPdf.ts";
import type {FileValidationResult} from "@/utils/verifySignature/verifySignature.ts";
import AgreementDialog from "@/components/agreement-dialog.tsx";
import { refreshContext } from "@/utils/refreshContext";
import {useTranslation} from "react-i18next";
import {useSessionAuthStore} from "@/utils/zustandStores/useSessionAuthStore.ts";
import {ResetPinFlow} from "@/components/reset-pin-flow.tsx";

GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

/** Image for the signature box */
// const SIG_IMAGE_DATA_URL = "public/STSLogo.png"
const SIG_IMAGE_DATA_URL = "/STSLogo.png"

/* -------------------------------------------------------------------------- */
/*                                PdfPreview                                  */
/* -------------------------------------------------------------------------- */
// --- HELPER 1: Calculate lines exactly fitting a width for Helvetica ---
//  Now returns the width of the widest line found
function calculateLayout(
    text: string,
    maxWidth: number,
    fontSize: number = 12
): { lines: string[]; maxLineWidth: number } {
    if (typeof document === 'undefined') return { lines: [text], maxLineWidth: 0 };

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return { lines: [text], maxLineWidth: 0 };

    ctx.font = `${fontSize}px Helvetica, Arial, sans-serif`;

    const paragraphs = text.split('\n');
    const lines: string[] = [];
    let maxLineWidth = 0;

    paragraphs.forEach(paragraph => {
        const words = paragraph.split(' ');
        let currentLine = words[0];

        for (let i = 1; i < words.length; i++) {
            const word = words[i];
            const width = ctx.measureText(currentLine + " " + word).width;
            if (width < maxWidth) {
                currentLine += " " + word;
            } else {
                lines.push(currentLine);
                const lw = ctx.measureText(currentLine).width;
                if (lw > maxLineWidth) maxLineWidth = lw;
                currentLine = word;
            }
        }
        lines.push(currentLine);
        const lw = ctx.measureText(currentLine).width;
        if (lw > maxLineWidth) maxLineWidth = lw;
    });

    return { lines, maxLineWidth };
}

function getLayoutMetrics(
    w: number,
    h: number,
    text: string,
    reserveImageSpace: boolean
) {
    const padding = 8;
    const gap = 16;
    const fontSize = 12;
    const lineHeight = 14;

    const maxPotentialImgH = h - 8;
    const maxPotentialImgW = Math.min(maxPotentialImgH * 0.9, w * 0.3);

    const reservedRight = reserveImageSpace ? (maxPotentialImgW + gap) : 0;
    const maxTextW = Math.max(40, w - padding - reservedRight - padding);

    const { lines, maxLineWidth } = calculateLayout(text, maxTextW, fontSize);

    const textBlockHeight = lines.length * lineHeight;

    let renderImgH = Math.max(lineHeight, textBlockHeight);
    let renderImgW = renderImgH * 0.9;

    const maxAllowedW = w * 0.3;
    if (renderImgW > maxAllowedW) {
        renderImgW = maxAllowedW;
        renderImgH = renderImgW / 0.9;
    }

    const minHeight = textBlockHeight + 16;

    return {
        lines,
        minHeight,
        renderImgH,
        renderImgW,
        maxLineWidth
    };
}

export function PdfPreview(
{
    file,
    onPlaceChange,
    textColor = "black",
    includeImage = true,
    onPageChange,
    readonly = false,
}:
{
    file: File | null;
    onPlaceChange?: (pos:
    {
        page: number;
        rectPdf: { x: number; y: number; w: number; h: number };
    }) => void;
    textColor?: "black" | "white";
    includeImage?: boolean;
    onPageChange?: (info: { page: number; total: number }) => void;
    readonly?: boolean;
}) {
    const interactive = !readonly && typeof onPlaceChange === "function";

    const { t } = useTranslation();

    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [pageNum, setPageNum] = useState(1);
    const [total, setTotal] = useState(1);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const pickZoom = () => {
        const w = window.innerWidth;
        if (w <= 340) return 0.34;
        if (w <= 380) return 0.38;
        if (w <= 420) return 0.42;
        if (w <= 640) return 0.55;
        if (w <= 820) return 0.7;
        if (w <= 1024) return 0.78;
        return 0.85;
    };

    const [zoom, setZoom] = useState<number>(() => typeof window !== "undefined" ? pickZoom() : 0.85);

    const [sig, setSig] = useState<{ x: number; y: number; w: number; h: number }>({x: 80, y: 520, w: 260, h: 80,});

    const dragRef = useRef<{
        mode: "none" | "move" | "resize";
        dx: number;
        dy: number;
        touchId?: number;
    }>({ mode: "none", dx: 0, dy: 0, touchId: undefined });

    const pageSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

    const signer = sessionStorage.getItem("selectedCertSubject") ?? t("Nume Prenume");
    const previewTextColor = textColor === "white" ? "#FFFFFF" : "#111111";

    const [layoutMetrics, setLayoutMetrics] = useState<{
        lines: string[];
        minHeight: number;
        renderImgH: number;
        renderImgW: number;
    } | null>(null);

    const [maxWidthLimit, setMaxWidthLimit] = useState(2000);

    const fullText = t("SignerBlock", {
        name: signer,
        date: new Date().toLocaleString('en-GB')
    });

    useEffect(() =>
    {
        const onResize = () => setZoom(pickZoom());
        window.addEventListener("resize", onResize);
        window.addEventListener("orientationchange", onResize);
        return () =>
        {
            window.removeEventListener("resize", onResize);
            window.removeEventListener("orientationchange", onResize);
        };
    }, []);

    useEffect(() =>
    {
        let cancelled = false;
        (async () =>
        {
            if (!file) return;
            const bytes = new Uint8Array(await file.arrayBuffer());
            const doc = await getDocument({ data: bytes }).promise;
            if (!cancelled)
            {
                setPdf(doc);
                setTotal(doc.numPages);
                setPageNum(1);
                onPageChange?.({ page: 1, total: doc.numPages });
            }
        })();
        return () => { cancelled = true; };
    }, [file]);

    useEffect(() =>
    {
        if (!pdf || !canvasRef.current) return;

        (async () =>
        {
            const page = await pdf.getPage(pageNum);
            const vp = page.getViewport({ scale: zoom });
            const dpr = Math.max(1, window.devicePixelRatio || 1);
            const canvas = canvasRef.current;
            if (!canvas) return;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;

            canvas.width = Math.ceil(vp.width * dpr);
            canvas.height = Math.ceil(vp.height * dpr);
            canvas.style.width = `${Math.ceil(vp.width)}px`;
            canvas.style.height = `${Math.ceil(vp.height)}px`;

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
            pageSizeRef.current = { w: Math.ceil(vp.width), h: Math.ceil(vp.height) };
        })();
    }, [pdf, pageNum, zoom]);

    useEffect(() => {
        const metrics = getLayoutMetrics(sig.w, sig.h, fullText, true);
        setLayoutMetrics(metrics);

        const naturalMetrics = getLayoutMetrics(10000, 10000, fullText, true);
        const naturalTextW = naturalMetrics.maxLineWidth;
        const naturalImgW = naturalMetrics.renderImgW;
        const resizeReservationW = Math.max(naturalImgW, 40);
        const maxW = 8 + naturalTextW + 16 + resizeReservationW + 8 + 4;
        setMaxWidthLimit(maxW);

    }, [sig.w, sig.h, fullText]);

    const hitHandle = (mx: number, my: number) =>
    {
        const handle = 14;
        return (
            mx >= sig.x + sig.w - handle &&
            mx <= sig.x + sig.w &&
            my >= sig.y + sig.h - handle &&
            my <= sig.y + sig.h
        );
    };

    const onMouseDown = (e: React.MouseEvent) =>
    {
        if (!interactive) return;

        const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        if (hitHandle(mx, my))
        {
            dragRef.current = { mode: "resize", dx: sig.x + sig.w - mx, dy: sig.y + sig.h - my };
        }
        else if (mx >= sig.x && mx <= sig.x + sig.w && my >= sig.y && my <= sig.y + sig.h)
        {
            dragRef.current = { mode: "move", dx: mx - sig.x, dy: my - sig.y };
        }
        else
        {
            dragRef.current = { mode: "none", dx: 0, dy: 0 };
        }
    };

    const onMouseMove = (e: React.MouseEvent) =>
    {
        if (!interactive) return;

        const { mode, dx, dy } = dragRef.current;
        if (mode === "none") return;

        const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const { w: pw, h: ph } = pageSizeRef.current;

        if (mode === "move")
        {
            let nx = Math.max(0, Math.min(pw - sig.w, mx - dx));
            let ny = Math.max(0, Math.min(ph - sig.h, my - dy));
            setSig((s) => ({ ...s, x: nx, y: ny }));
        }
        else
        {
            let rawW = mx + dx - sig.x;
            let nw = Math.max(140, Math.min(pw - sig.x, rawW));

            if (nw > maxWidthLimit) nw = maxWidthLimit;

            const { minHeight: requiredH } = getLayoutMetrics(nw, 50, fullText, true);

            setSig((s) => ({ ...s, w: nw, h: requiredH }));
        }
    };

    const finishDrag = () =>
    {
        if (!interactive) return;

        dragRef.current.mode = "none";

        const { h: ph } = pageSizeRef.current;
        const xPdf = sig.x / zoom;
        const yPdf = (ph - (sig.y + sig.h)) / zoom;
        const wPdf = sig.w / zoom;
        const hPdf = sig.h / zoom;

        onPlaceChange?.({
            page: pageNum,
            rectPdf: { x: xPdf, y: yPdf, w: wPdf, h: hPdf },
        });
    };

    const getLocalXY = (el: HTMLElement, clientX: number, clientY: number) =>
    {
        const r = el.getBoundingClientRect();
        return { x: clientX - r.left, y: clientY - r.top };
    };

    const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) =>
    {
        if (!interactive) return;

        e.preventDefault();

        const target = e.currentTarget;
        const t = e.touches[0];
        if (!t) return;

        const { x: mx, y: my } = getLocalXY(target, t.clientX, t.clientY);

        if (hitHandle(mx, my))
        {
            dragRef.current = { mode: "resize", dx: sig.x + sig.w - mx, dy: sig.y + sig.h - my, touchId: t.identifier };
        }
        else if (mx >= sig.x && mx <= sig.x + sig.w && my >= sig.y && my <= sig.y + sig.h)
        {
            dragRef.current = { mode: "move", dx: mx - sig.x, dy: my - sig.y, touchId: t.identifier };
        }
        else
        {
            dragRef.current = { mode: "none", dx: 0, dy: 0, touchId: undefined };
        }
    };

    const onTouchMove = (e: React.TouchEvent<HTMLDivElement>) =>
    {
        if (!interactive) return;

        const { mode, dx, dy, touchId } = dragRef.current;
        if (mode === "none") return;
        e.preventDefault();

        const target = e.currentTarget;
        const t = Array.from(e.touches).find((tt) => tt.identifier === touchId) ?? e.touches[0];
        if (!t) return;

        const { x: mx, y: my } = getLocalXY(target, t.clientX, t.clientY);
        const { w: pw, h: ph } = pageSizeRef.current;

        if (mode === "move")
        {
            let nx = Math.max(0, Math.min(pw - sig.w, mx - dx));
            let ny = Math.max(0, Math.min(ph - sig.h, my - dy));
            setSig((s) => ({ ...s, x: nx, y: ny }));
        }
        else
        {
            let rawW = mx + dx - sig.x;
            let nw = Math.max(140, Math.min(pw - sig.x, rawW));

            if (nw > maxWidthLimit) nw = maxWidthLimit;

            const { minHeight: requiredH } = getLayoutMetrics(nw, 50, fullText, true);

            setSig((s) => ({ ...s, w: nw, h: requiredH }));
        }
    };

    return (
        <div className="w-full flex flex-col items-center">
            {/* Toolbar */}
            <div className="flex items-center gap-2 mb-3 select-none">
                <Button variant="ghost" size="icon" disabled={pageNum <= 1}
                        onClick={() => setPageNum((p) => { const n = Math.max(1, p - 1); onPageChange?.({ page: n, total }); return n; })}>
                    <ChevronLeft className="h-5 w-5" />
                </Button>
                <span className="text-sm tabular-nums">{pageNum} / {total}</span>
                <Button variant="ghost" size="icon" disabled={pageNum >= total}
                        onClick={() => setPageNum((p) => { const n = Math.min(total, p + 1); onPageChange?.({ page: n, total }); return n; })}>
                    <ChevronRight className="h-5 w-5" />
                </Button>
            </div>

            <div
                className="inline-block rounded-md border bg-background overflow-hidden relative"
                onMouseDown={interactive ? onMouseDown : undefined}
                onMouseMove={interactive ? onMouseMove : undefined}
                onMouseUp={interactive ? finishDrag : undefined}
                onMouseLeave={interactive ? finishDrag : undefined}
                onTouchStart={interactive ? onTouchStart : undefined}
                onTouchMove={interactive ? onTouchMove : undefined}
                onTouchEnd={interactive ? finishDrag : undefined}
                onTouchCancel={interactive ? finishDrag : undefined}
                style={{ touchAction: interactive ? "none" : "auto", userSelect: "none" }}
            >
                <canvas ref={canvasRef} className="block"/>

                {interactive && (
                    <>
                        {/* Signature Box */}
                        <div
                            className="absolute border-2 border-sky-500 bg-sky-500/10 rounded pointer-events-none"
                            style={{left: sig.x, top: sig.y, width: sig.w, height: sig.h}}
                        />

                        {/* Content Container */}
                        <div
                            className="absolute pointer-events-none p-2 flex items-center justify-center gap-4"
                            style={{
                                left: sig.x,
                                top: sig.y,
                                width: sig.w,
                                height: sig.h,
                                boxSizing: "border-box",
                            }}
                        >
                            {/* Text Block - Render Explicit Lines */}
                            <div
                                className="leading-tight"
                                style={{
                                    color: previewTextColor,
                                    fontSize: "12px",
                                    lineHeight: "14px",
                                    fontFamily: "Helvetica, Arial, sans-serif",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                }}
                            >
                                {layoutMetrics?.lines.map((line, i) => (
                                    <div key={i}>{line}</div>
                                ))}
                            </div>

                            {/* Image Block */}
                            {layoutMetrics && (
                                <img
                                    src={SIG_IMAGE_DATA_URL}
                                    alt="signature-mark"
                                    className="block object-contain shrink-0"
                                    style={{
                                        height: layoutMetrics.renderImgH,
                                        width: layoutMetrics.renderImgW,
                                        objectFit: "contain",
                                        visibility: includeImage ? "visible" : "hidden",
                                    }}
                                />
                            )}
                        </div>

                        {/* Drag Handles */}
                        <div
                            className="absolute rounded"
                            style={{left: sig.x, top: sig.y, width: sig.w, height: sig.h, cursor: "move"}}
                        />
                        <div
                            className="absolute bg-sky-500 rounded-sm"
                            style={{
                                left: sig.x + sig.w - 8,
                                top: sig.y + sig.h - 8,
                                width: 12,
                                height: 12,
                                cursor: "nwse-resize",
                            }}
                        />
                    </>
                )}
            </div>
        </div>
    );
}

/* -------------------------------------------------------------------------- */
/*                                  Page UI                                   */

/* -------------------------------------------------------------------------- */

export function FileUpload()
{
    const { t } = useTranslation();

    const [files, setFiles] = useState<File[]>([]);

    const certEncryption = useAuthStore((s) => s.certEncryption);
    const tc = useAuthStore((s) => s.tc);
    const gdpr = useAuthStore((s) => s.gdpr);

    //signature validation
    const [validationResults, setValidationResults] = useState<FileValidationResult[]>([]);

    // Preview state
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isSigning, setIsSigning] = useState(false);

    // Agreement dialog
    const [isAgreementOpen, setIsAgreementOpen] = useState(false);

    // Certificate selection
    const [isSelectCertOpen, setIsSelectCertOpen] = useState(false);
    const [selectedCertId, setSelectedCertId] = useState<string | null>(null);
    const [selectedCertFirstLogin, setSelectedCertFirstLogin] = useState<boolean | null>(null);
    const [selectedCertPem, setSelectedCertPem] = useState<string | null>(null);
    const [pin, setPin] = useState("");
    const [showPin, setShowPin] = useState(false);
    const [pinError, setPinError] = useState<string | null>(null);
    const [isCheckingPin, setIsCheckingPin] = useState(false);
    const [wrongPinCount, setWrongPinCount] = useState(0);
    const [enablePinReset, setEnablePinReset] = useState(false);
    const [resetPinOpen, setResetPinOpen] = useState(false);

    const [signaturePlacement, setSignaturePlacement] = useState<{
        page: number;
        rectPdf: { x: number; y: number; w: number; h: number };
    } | null>(null);

    useEffect(() =>
    {
        refreshContext(false, t);
    }, [isSelectCertOpen]);

    // Preview text color toggle + logo toggle
    const [isWhiteText, setIsWhiteText] = useState(false);
    const [includeImage, setIncludeImage] = useState(true);

    const certs = useCertStore((s) => s.certs);

    const selectedCert = selectedCertId
        ? certs.find((c) => c.id === selectedCertId)
        : undefined;

    useEffect(() =>
    {
        if (isSelectCertOpen)
        {
            setSelectedCertId(null);
            setPin("");
            setPinError(null);
            setShowPin(false);
            setIsCheckingPin(false);
            sessionStorage.removeItem("selectedCertSubject");
        }
    }, [isSelectCertOpen]);

    const [showDocsDownloadDialog, setShowDocsDownloadDialog] = useState(false);
    const [docsToDownload, setDocsToDownload] = useState<{ tc?: string; gdpr?: string }>({});

    const fmt = (d: string) => new Date(d).toLocaleDateString();

    const onDrop = useCallback((acceptedFiles: File[]) =>
    {
        setFiles((prev) => [...prev, ...acceptedFiles]);
    }, []);

    const {getRootProps, getInputProps, isDragActive} = useDropzone({
        onDrop,
        multiple: true,
        accept: {"application/pdf": [".pdf"]},
    });

    const removeFile = (index: number) =>
    {
        setFiles((prev) => prev.filter((_, i) => i !== index));
    };

    async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array>
    {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        return new Uint8Array(await blob.arrayBuffer());
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    function concatUint8Arrays(a: Uint8Array, b: Uint8Array): Uint8Array {
        const out = new Uint8Array(a.length + b.length);
        out.set(a, 0);
        out.set(b, a.length);
        return out;
    }

    function escapePdfString(s: string): string
    {
        return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    }

    function attachSignatureAppearance(
        pdfDoc: PDFDocument,
        widgetDict: PDFDict,
        params: {
            width: number;
            height: number;
            line1: string;
            line2: string;
            font: PDFFont;
            textColor: "black" | "white";
            img?: PDFImage;
            shouldDrawImage: boolean;
        }
    )
    {
        const { width: w, height: h, line1, line2, font, textColor, img, shouldDrawImage } = params;

        const textSize = 12;
        const lineHeight = 14;
        const padding = 8;
        const gap = 16;

        // --- 1. Layout Calculation ---
        const maxPotentialImgH = h - 8;
        const maxPotentialImgW = Math.min(maxPotentialImgH * 0.9, w * 0.3);
        const reservedRight = maxPotentialImgW + gap;
        const maxTextW = Math.max(10, w - padding - reservedRight - padding);

        // --- 2. Determine Text Lines & Width ---
        const fullText = `${line1}\n${line2}`;
        const allLines = wrapText(font, fullText, textSize, maxTextW);
        let actualMaxLineWidth = 0;
        allLines.forEach(l =>
        {
            const width = font.widthOfTextAtSize(l, textSize);
            if (width > actualMaxLineWidth) actualMaxLineWidth = width;
        });

        // --- 3. Determine Final Dimensions ---
        const textBlockHeight = allLines.length * lineHeight;

        let actualImgH = Math.max(lineHeight, textBlockHeight);
        let actualImgW = actualImgH * 0.9;

        const maxAllowedW = w * 0.3;
        if (actualImgW > maxAllowedW)
        {
            actualImgW = maxAllowedW;
            actualImgH = actualImgW / 0.9;
        }

        // --- 4. Positioning (CENTERED LOGIC) ---
        const groupWidth = actualMaxLineWidth + gap + actualImgW;
        const startX = Math.max(padding, (w - groupWidth) / 2);

        const textLeft = startX;
        const imgX = startX + actualMaxLineWidth + gap;

        const imgY = (h - actualImgH) / 2;
        const textTopY = (h / 2) + (textBlockHeight / 2) - (lineHeight * 0.2);

        // --- 5. Draw ---
        const lines: string[] = [];

        lines.push("q");
        lines.push(textColor === "white" ? "1 1 1 rg" : "0 0 0 rg");
        lines.push("BT");
        lines.push(`/F1 ${textSize} Tf`);
        let currentY = textTopY - (lineHeight * 0.8);
        lines.push(`1 0 0 1 ${textLeft.toFixed(2)} ${currentY.toFixed(2)} Tm`);

        allLines.forEach((ln, i) =>
        {
            if (i > 0) lines.push(`0 -${lineHeight.toFixed(2)} Td`);
            lines.push(`(${escapePdfString(ln)}) Tj`);
        });
        lines.push("ET");
        lines.push("Q");

        if (img && shouldDrawImage)
        {
            lines.push("q");
            lines.push(
                `${actualImgW.toFixed(2)} 0 0 ${actualImgH.toFixed(2)} ${imgX.toFixed(2)} ${imgY.toFixed(2)} cm`
            );
            lines.push(`/Im1 Do`);
            lines.push("Q");
        }

        const appearanceContent = lines.join("\n");
        const contentBytes = new TextEncoder().encode(appearanceContent);
        const resourcesEntries: any = { Font: pdfDoc.context.obj({ F1: (font as any).ref }) };
        if (img && shouldDrawImage) { resourcesEntries.XObject = pdfDoc.context.obj({ Im1: (img as any).ref }); }

        const resourcesDict = pdfDoc.context.obj(resourcesEntries);
        const appearanceStream = pdfDoc.context.stream(contentBytes,
        {
            Type: PDFName.of("XObject"), Subtype: PDFName.of("Form"), FormType: PDFNumber.of(1),
            BBox: pdfDoc.context.obj([0, 0, w, h]), Resources: resourcesDict,
        });

        const appearanceRef = pdfDoc.context.register(appearanceStream);
        const apDict = pdfDoc.context.obj({ N: appearanceRef });

        widgetDict.set(PDFName.of("AP"), apDict);
    }

    function wrapText(font: PDFFont, text: string, fontSize: number, maxWidth: number) {
        const paragraphs = text.split('\n');
        const finalLines: string[] = [];

        for (const paragraph of paragraphs) {
            if (paragraph.length === 0) {
                finalLines.push("");
                continue;
            }
            const words = paragraph.split(/\s+/);
            let current = "";
            for (const word of words) {
                const cand = current ? `${current} ${word}` : word;
                if (font.widthOfTextAtSize(cand, fontSize) <= maxWidth) {
                    current = cand;
                } else {
                    if (current) finalLines.push(current);
                    if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
                        finalLines.push(word);
                        current = "";
                    } else {
                        current = word;
                    }
                }
            }
            if (current) finalLines.push(current);
        }
        return finalLines;
    }

    // =========================================================================
    // INCREMENTAL SIGNING FIX — Helper: enumerate existing signature fields
    // WITHOUT calling pdfDoc.getForm() which can have side effects that
    // contaminate the incremental save (normalizing fields, creating DR, etc.)
    // =========================================================================
    function enumerateSignatureFields(pdfDoc: PDFDocument): string[]
    {
        const names: string[] = [];
        const acroFormRaw = pdfDoc.catalog.get(PDFName.of("AcroForm"));
        if (!acroFormRaw) return names;

        let acroFormDict: PDFDict;
        try {
            acroFormDict = pdfDoc.context.lookup(acroFormRaw, PDFDict);
        } catch {
            return names;
        }

        const fieldsRaw = acroFormDict.get(PDFName.of("Fields"));
        if (!fieldsRaw) return names;

        let fieldsArr: PDFArray;
        try {
            fieldsArr = fieldsRaw instanceof PDFArray
                ? fieldsRaw
                : pdfDoc.context.lookup(fieldsRaw, PDFArray);
        } catch {
            return names;
        }

        for (let i = 0; i < fieldsArr.size(); i++)
        {
            const ref = fieldsArr.get(i);
            if (!ref) continue;
            let dict: PDFDict;
            try {
                dict = ref instanceof PDFDict
                    ? ref
                    : pdfDoc.context.lookup(ref, PDFDict);
            } catch {
                continue;
            }

            const ft = dict.get(PDFName.of("FT"));
            if (!ft || String(ft) !== "/Sig") continue;

            const tVal = dict.get(PDFName.of("T"));
            if (tVal instanceof PDFString) {
                names.push(tVal.decodeText());
            } else if (tVal instanceof PDFHexString) {
                names.push(tVal.decodeText());
            }
        }
        return names;
    }

    async function preparePdf(
        file: File,
        placement?: {
            page: number;
            rectPdf: { x: number; y: number; w: number; h: number };
        },
        opts?: { textColor?: "black" | "white"; includeImage?: boolean },
    )
    {
        // -- Store original name
        const originalName = file.name.replace(/\.[^/.]+$/, "");

        // --- Load original bytes and document
        const arrayBuffer = await file.arrayBuffer();
        const originalBytes = new Uint8Array(arrayBuffer);

        const pdfDoc = await PDFDocument.load(originalBytes, {
            updateMetadata: false,
        });

        // --- PAGE ---
        const pageIndex = Math.max(0, (placement?.page ?? 1) - 1);
        const page = pdfDoc.getPage(pageIndex);
        const pageRef = page.ref;

        // =====================================================================
        // FIX 1: Check for existing signatures WITHOUT getForm()/getFields().
        //
        // pdfDoc.getForm() can have side effects: it may normalize fields,
        // create default appearance (DA) strings, add default resources (DR)
        // to the AcroForm, etc. These modifications happen AFTER
        // PDFDocument.load() but BEFORE takeSnapshot(). The incremental save
        // mechanism may detect these in-memory changes as differences from the
        // original bytes and include them in the incremental update. PAdES
        // validators then flag these as "unauthorized modifications" and
        // invalidate the first signature.
        //
        // By manually traversing the AcroForm dictionary, we avoid ALL
        // form-machinery side effects. This keeps the document pristine
        // before the snapshot.
        // =====================================================================
        const existingSignatureFieldNames = enumerateSignatureFields(pdfDoc);
        const hasExistingSignatures = existingSignatureFieldNames.length > 0;

        // Snapshot only if we already have signatures (for incremental save)
        const snapshot = hasExistingSignatures ? pdfDoc.takeSnapshot() : null;

        // --- Next signature field name
        const nextSignatureNameString = nextSignatureName(existingSignatureFieldNames);

        // --- Placement box
        const r = placement?.rectPdf ?? { x: 50, y: 50, w: 200, h: 80 };
        const { x, y, w, h } = r;

        // --- Signature dictionary (placeholder ByteRange & Contents)
        const brArray = constructByteRangeOfZero(pdfDoc);
        const date = new Date();

        const sigValueDict = pdfDoc.context.obj({
            Filter: PDFName.of("Adobe.PPKLite"),
            M: PDFString.of(pdfDate(date)),
            Type: PDFName.of("Sig"),
            Name: PDFHexString.fromText(nextSignatureNameString),
            SubFilter: PDFName.of("ETSI.CAdES.detached"),
            ByteRange: brArray,
            Contents: PDFHexString.of("0".repeat(24576)),
        });
        const sigValueRef = pdfDoc.context.register(sigValueDict);

        // --- Font ---
        // Use StandardFonts.Helvetica:
        //   - No fontkit registration needed
        //   - Type1 font with WinAnsiEncoding — compatible with (text) Tj
        //   - No tofu boxes
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

        const signerName =
            sessionStorage.getItem("selectedCertSubject") ?? t("Semnatar necunoscut");
        const line1 = t("SignerLine", { name: signerName });
        const line2 = t("SigningDateLine", { date: date.toLocaleString('en-GB') });

        // --- Optional image
        let img: PDFImage | undefined;
        if (opts?.includeImage)
        {
            try
            {
                const imgBytes = await dataUrlToBytes(SIG_IMAGE_DATA_URL);
                try
                {
                    img = await pdfDoc.embedPng(imgBytes);
                }
                catch
                {
                    img = await pdfDoc.embedJpg(imgBytes);
                }
            }
            catch (e)
            {
                console.warn("No signature image available:", e);
            }
        }

        // --- Transparent signature widget
        const widgetDict = pdfDoc.context.obj({
            Type: PDFName.of("Annot"),
            Subtype: PDFName.of("Widget"),
            FT: PDFName.of("Sig"),
            Rect: pdfDoc.context.obj([x, y, x + w, y + h]),
            P: pageRef,
            T: PDFString.of(nextSignatureNameString),
            F: PDFNumber.of(132),
            V: sigValueRef,
        });

        attachSignatureAppearance(pdfDoc, widgetDict, {
            width: w,
            height: h,
            line1,
            line2,
            font,
            textColor: opts?.textColor ?? "black",
            img,
            shouldDrawImage: !!opts?.includeImage
        });

        const widgetRef = pdfDoc.context.register(widgetDict);

        // =====================================================================
        // FIX 2: Annots handling — preserve indirect references.
        //
        // The old code did:
        //   const annots = page.node.lookupMaybe("Annots", PDFArray) ?? new [];
        //   annots.push(widgetRef);
        //   page.node.set("Annots", annots);
        //
        // lookupMaybe() resolves indirect refs (e.g., /Annots 20 0 R → [15 0 R]).
        // Then set() replaces the page's Annots entry with the RESOLVED array,
        // converting it from an indirect reference to an inline array:
        //   Before: /Annots 20 0 R
        //   After:  /Annots [ 15 0 R  25 0 R ]
        //
        // This structural change (indirect → direct) is flagged by PAdES
        // validators as an unauthorized modification to the page object.
        //
        // Fix: check the raw Annots value. If it's an indirect ref, modify
        // the array in place and mark the ARRAY's ref for save — without
        // touching the page dict at all. If it's direct or missing, handle
        // accordingly.
        // =====================================================================
        let needToMarkPage = false;
        const rawAnnots = page.node.get(PDFName.of("Annots"));

        if (rawAnnots instanceof PDFRef)
        {
            // Annots is an indirect reference — modify array in place, keep ref
            const annotsArr = pdfDoc.context.lookup(rawAnnots, PDFArray);
            annotsArr.push(widgetRef);
            // Mark the ARRAY object for save (not the page — page dict unchanged)
            if (snapshot) snapshot.markRefForSave(rawAnnots);
            // Don't mark page — /Annots still points to same ref
        }
        else if (rawAnnots instanceof PDFArray)
        {
            // Annots is a direct (inline) array — modify in place
            rawAnnots.push(widgetRef);
            needToMarkPage = true; // page dict changed (inline array modified)
        }
        else
        {
            // No Annots — create new direct array
            page.node.set(PDFName.of("Annots"), pdfDoc.context.obj([widgetRef]));
            needToMarkPage = true; // page dict changed (Annots added)
        }

        // =====================================================================
        // ACROFORM & FIELDS — same careful indirect-ref-preserving approach
        // =====================================================================
        const acroKey = PDFName.of("AcroForm");
        let acroFormRef = pdfDoc.catalog.get(acroKey);
        let acroFormDict: PDFDict | undefined;
        let needToMarkAcroForm = false;

        if (acroFormRef)
        {
            acroFormDict = pdfDoc.context.lookup(acroFormRef, PDFDict);

            // Set SigFlags if missing
            if (!acroFormDict.has(PDFName.of("SigFlags")))
            {
                acroFormDict.set(PDFName.of("SigFlags"), PDFNumber.of(3));
                needToMarkAcroForm = true;
            }

            // Handle Fields array — preserve indirect ref if present
            const rawFields = acroFormDict.get(PDFName.of("Fields"));

            if (rawFields instanceof PDFRef)
            {
                // Fields is indirect — modify in place, mark separately
                const fieldsArr = pdfDoc.context.lookup(rawFields, PDFArray);
                fieldsArr.push(widgetRef);
                if (snapshot) snapshot.markRefForSave(rawFields);
            }
            else if (rawFields instanceof PDFArray)
            {
                // Fields is direct — modify in place
                rawFields.push(widgetRef);
                needToMarkAcroForm = true;
            }
            else
            {
                // No Fields — create new direct array
                acroFormDict.set(PDFName.of("Fields"), pdfDoc.context.obj([widgetRef]));
                needToMarkAcroForm = true;
            }
        }
        else
        {
            // No AcroForm — create a new one
            acroFormDict = pdfDoc.context.obj({
                Fields: pdfDoc.context.obj([widgetRef]),
                SigFlags: PDFNumber.of(3),
            });
            const newAcroFormRef = pdfDoc.context.register(acroFormDict);
            pdfDoc.catalog.set(acroKey, newAcroFormRef);
            acroFormRef = newAcroFormRef;
            // New AcroForm is a new object — will be included automatically
        }

        // --- MARKING FOR INCREMENTAL SAVE ---
        if (snapshot)
        {
            // Mark page only if its dict actually changed
            if (needToMarkPage)
            {
                snapshot.markRefForSave(pageRef);
            }

            // Mark AcroForm only if its dict actually changed
            if (needToMarkAcroForm)
            {
                if (acroFormRef instanceof PDFRef)
                {
                    snapshot.markRefForSave(acroFormRef);
                }
                else
                {
                    // AcroForm is inline in Catalog — must save Catalog
                    const root = pdfDoc.context.trailerInfo.Root;
                    if (root instanceof PDFRef)
                    {
                        snapshot.markRefForSave(root);
                    }
                }
            }
        }

        // --- Serialize PDF
        let pdfBytes: Uint8Array;
        if (!hasExistingSignatures)
        {
            pdfBytes = await pdfDoc.save({ useObjectStreams: false });
        }
        else
        {
            const incBytes = await pdfDoc.saveIncremental(snapshot!);
            pdfBytes = concatUint8Arrays(originalBytes, incBytes);
        }

        // ============================================================
        // FORCE TRAILING NEWLINE
        // ============================================================
        if (pdfBytes.length > 0)
        {
            const lastByte = pdfBytes[pdfBytes.length - 1];
            if (lastByte !== 10 && lastByte !== 13)
            {
                const newBytes = new Uint8Array(pdfBytes.length + 1);
                newBytes.set(pdfBytes);
                newBytes[pdfBytes.length] = 10;
                pdfBytes = newBytes;
            }
        }

        // --- Prepare for signing
        const spans = locateByteRangeSpans(pdfBytes);
        const brValues: [number, number, number, number] =
            calculateByteRange(pdfBytes);

        const pdfPreparedForSigning = replaceByteRangeInPlace(
            pdfBytes,
            brValues,
            spans,
        );

        const digestBytes = await hashForByteRange(
            pdfPreparedForSigning,
            brValues,
            "SHA-256",
        );

        const certificate = selectedCertPem ? loadCertificate(selectedCertPem) : null;
        if (!certificate)
        {
            throw new Error("Certificate is missing");
        }
        const cms = await createCMSSigned(digestBytes, certificate);

        const info = locateContentsPlaceholder(pdfPreparedForSigning);

        const finalPdf = replaceContentsHexInPlace(pdfPreparedForSigning, cms, {
            startBracket: info.startBracket,
            endBracket: info.endBracket,
            hexLen: info.hexLen,
        });

        const translatedFileName = t("signedPdfName", {name: originalName,});

        downloadFile(finalPdf, translatedFileName);

        sessionStorage.removeItem("isNewCert");
        sessionStorage.removeItem("newSetPin");
        sessionStorage.removeItem("selectedCertSubject");
    }

    function nextSignatureName(names: string[]): string
    {
        let max = 0, prefix = "Signature";
        for (const n of names)
        {
            const m = n.match(/^(.*?)(\d+)$/);
            if (m)
            {
                const num = parseInt(m[2], 10);
                if (num > max)
                {
                    max = num;
                    prefix = m[1];
                }
            }
        }
        return prefix + (max + 1);
    }

    function pemToArrayBuffer(pem: string): ArrayBuffer
    {
        const b64 = pem
            .replace(/-----BEGIN CERTIFICATE-----/, "")
            .replace(/-----END CERTIFICATE-----/, "")
            .replace(/\s+/g, "");

        const binary = atob(b64);
        const len = binary.length;
        const buffer = new ArrayBuffer(len);
        const view = new Uint8Array(buffer);

        for (let i = 0; i < len; i++) {
            view[i] = binary.charCodeAt(i);
        }
        return buffer;
    }

    function pdfDate(date: Date)
    {
        const pad = (n: number | string, len: number = 2): string => String(n).padStart(len, "0");

        const year = date.getUTCFullYear();
        const month = pad(date.getUTCMonth() + 1);
        const day = pad(date.getUTCDate());
        const hours = pad(date.getUTCHours());
        const minutes = pad(date.getUTCMinutes());
        const seconds = pad(date.getUTCSeconds());
        return `D:${year}${month}${day}${hours}${minutes}${seconds}Z`;
    }

    function loadCertificate(pem: string): pkijs.Certificate
    {
        const raw = pemToArrayBuffer(pem);

        const asn1 = asn1js.fromBER(raw);
        if (asn1.offset === -1)
        {
            throw new Error("Failed to parse ASN.1 structure");
        }

        return new pkijs.Certificate({schema: asn1.result});
    }

    async function getTimestampToken(signatureBytes: Uint8Array)
    {
        const hash = await crypto.subtle.digest("SHA-256", signatureBytes);

        const tsReq = new pkijs.TimeStampReq({
            version: 1,
            messageImprint: new pkijs.MessageImprint({
                hashAlgorithm: new pkijs.AlgorithmIdentifier({
                    algorithmId: "2.16.840.1.101.3.4.2.1"
                }),
                hashedMessage: new asn1js.OctetString({ valueHex: hash })
            }),
            nonce: new asn1js.Integer({ value: Math.floor(Math.random() * 1000000) }),
            certReq: true
        });

        const tsReqDer = tsReq.toSchema().toBER(false);

        const response = await fetch("/tsa", {
            method: "POST",
            headers: { "Content-Type": "application/timestamp-query" },
            body: tsReqDer
        });

        if (!response.ok) throw new Error("TSA Request failed");

        const tsResDer = await response.arrayBuffer();
        const asn1 = asn1js.fromBER(tsResDer);
        const tsRes = new pkijs.TimeStampResp({ schema: asn1.result });

        if (tsRes.status.status !== 0) {
            throw new Error("TSA Server returned error status: " + tsRes.status.status);
        }

        return tsRes.timeStampToken;
    }

    async function createCMSSigned(digest: Uint8Array, cert: pkijs.Certificate)
    {
        const certRaw = cert.toSchema().toBER(false);
        const certHash = await crypto.subtle.digest("SHA-256", certRaw);

        const certPoliciesExt = cert.extensions?.find(
            ext => ext.extnID === "2.5.29.32"
        );

        let policiesSequence: asn1js.Sequence | null = null;

        if (certPoliciesExt)
        {
            const asn1 = asn1js.fromBER(certPoliciesExt.extnValue.valueBlock.valueHex);
            if (asn1.offset !== -1)
            {
                policiesSequence = asn1.result as asn1js.Sequence;
            }
        }
        const issuerGeneralName = new asn1js.Constructed({
            idBlock: {tagClass: 3, tagNumber: 4},
            value: [cert.issuer.toSchema()]
        });

        const generalNames = new asn1js.Sequence({
            value: [issuerGeneralName]
        });
        const signingCertificateV2 = new pkijs.Attribute({
            type: "1.2.840.113549.1.9.16.2.47",
            values: [
                new asn1js.Sequence({
                    value: [
                        new asn1js.Sequence({
                            value: [
                                new asn1js.Sequence({
                                    value: [
                                        new asn1js.OctetString({valueHex: certHash}),
                                        new asn1js.Sequence({
                                            value: [
                                                generalNames,
                                                cert.serialNumber
                                            ]
                                        })
                                    ]
                                })
                            ]
                        }),
                        ...(policiesSequence ? [policiesSequence] : [])
                    ]
                })
            ]
        });

        const signedAttrs = new pkijs.SignedAndUnsignedAttributes({
            type: 0,
            attributes: [
                new pkijs.Attribute({
                    type: "1.2.840.113549.1.9.3",
                    values: [new asn1js.ObjectIdentifier({value: "1.2.840.113549.1.7.1"})]
                }),
                new pkijs.Attribute({
                    type: "1.2.840.113549.1.9.4",
                    values: [new asn1js.OctetString({valueHex: digest})]
                }),
                signingCertificateV2,
            ]
        });

        const signerInfo = new pkijs.SignerInfo({
            version: 1,
            sid: new pkijs.IssuerAndSerialNumber({
                issuer: cert.issuer,
                serialNumber: cert.serialNumber
            }),
            digestAlgorithm: new pkijs.AlgorithmIdentifier({
                algorithmId: "2.16.840.1.101.3.4.2.1",
                algorithmParams: new asn1js.Null()
            }),
            signatureAlgorithm: new pkijs.AlgorithmIdentifier({
                algorithmId: " 1.2.840.10045.4.3.2",
                algorithmParams: new asn1js.ObjectIdentifier({
                    value: "1.2.840.10045.3.1.7"
                })
            }),
            signedAttrs
        });

        if (!signerInfo.signedAttrs)
        {
            throw new Error("CMS SignerInfo has no signed attributes");
        }
        const tbs = signerInfo.signedAttrs.toSchema().toBER(false);

        let tbsv2 = new Uint8Array(tbs);
        tbsv2[0] = 0x31;
        const signature = await externalSignFn(new Uint8Array(tbsv2));

        const signatureBytes = base64ToBytes(signature);
        signerInfo.signature = new asn1js.OctetString({
            valueHex: signatureBytes
        });

        try
        {
            const tst = await getTimestampToken(new Uint8Array(signatureBytes));
            if (!tst)
            {
                throw new Error("Failed to obtain timestamp token");
            }

            const timestampAttr = new pkijs.Attribute({
                    type: "1.2.840.113549.1.9.16.2.14",
                    values: [tst.toSchema()]
            });

            signerInfo.unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
                    type: 1,
                    attributes: [timestampAttr]
            });
        }
        catch (e)
        {
        }

        const cmsSigned = new pkijs.SignedData({
            encapContentInfo: new pkijs.EncapsulatedContentInfo({
                eContentType: "1.2.840.113549.1.7.1",
            }),
            signerInfos: [signerInfo],
            certificates: [cert],
            digestAlgorithms: [
                new pkijs.AlgorithmIdentifier({
                    algorithmId: "2.16.840.1.101.3.4.2.1",
                    algorithmParams: new asn1js.Null()
                })
            ]
        });

        const cmsContentInfo = new pkijs.ContentInfo({
            contentType: "1.2.840.113549.1.7.2",
            content: cmsSigned.toSchema(true)
        });

        const derBuffer = cmsContentInfo.toSchema().toBER(false);
        return new Uint8Array(derBuffer);
    }

    async function externalSignFn(tbs: Uint8Array)
    {
        const digest = await crypto.subtle.digest("SHA-256", tbs);

        let encryptedPinB64;

        const isNewCert = sessionStorage.getItem("isNewCert")
        const newPin = sessionStorage.getItem("newSetPin");

        if (!certEncryption)
        {
            throw new Error("Missing certificate encryption key");
        }

        if(isNewCert === "true")
        {
            if(newPin)
            {
                encryptedPinB64 = await rsaOaepEncryptToBase64(certEncryption, newPin);
            }
        }
        else
        {
            encryptedPinB64 = await rsaOaepEncryptToBase64(certEncryption, pin);
        }

        if (!encryptedPinB64)
        {
            throw new Error("Missing encrypted PIN");
        }

        if (!selectedCertPem)
        {
            throw new Error("No certificate selected");
        }

        const res = await signPdf("SIGN", encryptedPinB64, selectedCertPem, [toBase64(digest)], ["SHA-256"] );

        return res;
    }

    function toBase64(buffer: ArrayBuffer): string
    {
        let binary = '';
        const bytes = new Uint8Array(buffer);
        for (let i = 0; i < bytes.length; i++)
        {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    type ByteRangeSpans = { nums: Array<{ start: number; len: number }> };

    function locateByteRangeSpans(pdf: Uint8Array): ByteRangeSpans
    {
        const ndl = new TextEncoder().encode("/ByteRange");
        const idxOfLast = (hay: Uint8Array, needle: Uint8Array) =>
        {
            outer: for (let i = hay.length - needle.length; i >= 0; i--)
            {
                for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;

                return i;
            }
            return -1;
        };

        const p = idxOfLast(pdf, ndl);
        if (p < 0) throw new Error("'/ByteRange' not found");

        let i = p + ndl.length;
        const isWS = (b: number) => b === 0x20 || b === 0x09 || b === 0x0D || b === 0x0A;

        while (i < pdf.length && isWS(pdf[i])) i++;

        if (pdf[i] !== 0x5B) throw new Error("'[' after /ByteRange not found");

        i++;

        const nums: Array<{ start: number; len: number }> = [];
        while (i < pdf.length && nums.length < 4)
        {
            while (i < pdf.length && isWS(pdf[i])) i++;

            const s = i;

            while (i < pdf.length && pdf[i] >= 0x30 && pdf[i] <= 0x39) i++;

            const len = i - s;

            if (len === 0) throw new Error("Expected number in /ByteRange");

            nums.push({start: s, len});

            while (i < pdf.length && isWS(pdf[i])) i++;

            if (pdf[i] === 0x5D) break;
        }

        if (nums.length !== 4) throw new Error("Did not find 4 numbers in /ByteRange");

        return {nums};
    }

    type ByteRange = [number, number, number, number];

    async function hashForByteRange(
        pdf: Uint8Array,
        br: ByteRange,
        hashAlg: "SHA-256" | "SHA-384" | "SHA-512"
    ): Promise<Uint8Array> {
        const [s1, l1, s2, l2] = br;

        const out = new Uint8Array(l1 + l2);
        out.set(pdf.subarray(s1, s1 + l1), 0);
        out.set(pdf.subarray(s2, s2 + l2), l1);

        const digest = await crypto.subtle.digest(hashAlg, out);
        return new Uint8Array(digest);
    }

    function replaceContentsHexInPlace(
        pdf: Uint8Array,
        cms: Uint8Array,
        loc: { startBracket: number; endBracket: number; hexLen: number }
    ): Uint8Array
    {
        const out = new Uint8Array(pdf);
        let cmsHex = Array.from(cms, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();

        if (cmsHex.length > loc.hexLen)
        {
            throw new Error(`CMS hex (${cmsHex.length}) exceeds placeholder (${loc.hexLen}).`);
        }
        cmsHex = cmsHex.padEnd(loc.hexLen, "0");

        let j = 0;

        for (let i = loc.startBracket + 1; i < loc.endBracket; i++)
        {
            const ch = out[i];
            const isWS = ch === 0x20 || ch === 0x09 || ch === 0x0D || ch === 0x0A;

            if (isWS) continue;

            const code = cmsHex.charCodeAt(j++);
            out[i] = code;
        }

        if (j !== cmsHex.length)
        {
            throw new Error(`Placeholder had ${loc.hexLen} hex digits, but wrote ${j}.`);
        }
        return out;
    }

    function locateContentsPlaceholder(pdf: Uint8Array)
    {
        const text = new TextDecoder("latin1").decode(pdf);
        const re = /\/Contents\s*<([\da-fA-F\s]+)>/g;
        const matches: RegExpExecArray[] = [];

        for (let m; (m = re.exec(text)); ) matches.push(m);

        if (matches.length === 0)
        {
            throw new Error("Couldn't find '/Contents <...>' in PDF.");
        }

        const which = matches.length - 1;
        const m = matches[which];
        const fullStart = m.index;
        const inner = m[1];
        const startBracket = text.indexOf("<", fullStart);
        const endBracket = text.indexOf(">", startBracket);

        if (startBracket < 0 || endBracket < 0)
        {
            throw new Error("Couldn't locate < or > around /Contents.");
        }

        const hexLen = inner.replace(/\s+/g, "").length;

        return { which, startBracket, endBracket, hexLen };
    }

    function base64ToBytes(b64: string): Uint8Array
    {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);

        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;

        return out;
    }

    function downloadFile(pdfPreparedForSigning: Uint8Array, nume: string)
    {
        const blob = new Blob([pdfPreparedForSigning], {type: 'application/pdf'});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');

        a.href = url;
        a.download = nume;
        document.body.appendChild(a);
        a.click();

        setTimeout(() =>
        {
            URL.revokeObjectURL(url);
            document.body.removeChild(a);
        }, 1000);
    }

    function replaceByteRangeInPlace(pdf: Uint8Array, values: [number, number, number, number], spans: ByteRangeSpans): Uint8Array
    {
        const out = new Uint8Array(pdf);
        for (let k = 0; k < 4; k++)
        {
            const {start, len} = spans.nums[k];
            const s = String(values[k]);

            if (s.length > len) throw new Error(`Value ${s} exceeds placeholder width ${len}`);

            const padded = s.padStart(len, "0");

            for (let j = 0; j < len; j++) out[start + j] = padded.charCodeAt(j);
        }
        return out;
    }

    function calculateByteRange(arrayBuffer: Uint8Array): [number, number, number, number]
    {
        const data = new Uint8Array(arrayBuffer);
        const textDecoder = new TextDecoder('latin1');
        const pdfText = textDecoder.decode(data);

        const marker = '/Contents <';

        const idx = pdfText.lastIndexOf(marker);
        if (idx === -1) throw new Error("Couldn't find '/Contents <' in PDF.");

        const startBracket = pdfText.indexOf('<', idx);
        const endBracket = pdfText.indexOf('>', startBracket);
        if (startBracket === -1 || endBracket === -1)
        {
            throw new Error("Couldn't locate the < or > of the Contents placeholder.");
        }

        const start1 = 0;
        const length1 = startBracket - start1;
        const start2 = endBracket + 1;
        const length2 = data.length - start2;

        return [start1, length1, start2, length2];
    }


    /** OPEN CERT PICKER FIRST */
    const handleSign = () =>
    {
        if (!files.length) return;
        setIsSelectCertOpen(true);
    };

    const handleConfirmSign = async () =>
    {
        if (!files.length) return;
        if (!selectedCertId)
        {
            alert(t("Alegeți un certificat înainte de semnare."));
            return;
        }

        try
        {
            setIsSigning(true);
            await preparePdf(
                files[0],
                signaturePlacement ?? undefined,
                {textColor: isWhiteText ? "white" : "black", includeImage: includeImage }
            );
            setIsPreviewOpen(false);
        }
        catch (error)
        {
            alert(t("A apărut o problemă la semnare."));
        }
        finally
        {
            setIsSigning(false);
        }
    };

    return (
        <div
            className="
                         *:data-[slot=card]:from-primary/5
                         *:data-[slot=card]:to-card
                         dark:*:data-[slot=card]:bg-card
                         grid grid-cols-1 gap-4 px-4
                         *:data-[slot=card]:bg-gradient-to-t
                         *:data-[slot=card]:shadow-xs
                         lg:px-6
                         @xl/main:grid-cols-2
                         @5xl/main:grid-cols-4
                      "
        >
            <div className="col-span-full flex flex-col items-center">
                <Card className="@container/card w-[80%] justify-self-center mx-auto">
                    <CardHeader>
                        <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
                            {t("Va rugam sa selectati fisierele pe care le doriti sa le semnati")}
                        </CardTitle>
                    </CardHeader>

                    <CardContent>
                        <div
                            {...getRootProps()}
                            className={cn(
                                "relative flex flex-col items-center justify-center w-full h-64 md:h-72 rounded-lg border-2 bg-background",
                                "border-dashed transition-colors",
                                isDragActive ? "border-primary" : "border-muted"
                            )}
                        >
                            <input {...getInputProps()} />
                            <UploadCloud className="mb-3 h-10 w-10 text-muted-foreground"/>
                            <p className="text-base text-muted-foreground">
                                {isDragActive ? "Drop files here…" : "Drag & drop files, or click to browse"}
                            </p>
                        </div>

                        {files.length > 0 && (
                            <div className="space-y-2 mt-4">
                                {files.map((file, idx) => (
                                    <div key={idx} className="flex items-center justify-between p-3 rounded-lg bg-secondary/10">
                                        <span className="truncate font-medium text-sm md:text-base text-foreground">{file.name}</span>
                                        <Button variant="outline" size="icon" onClick={() => removeFile(idx)}><X className="h-4 w-4"/></Button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>

                    <CardFooter className="flex justify-between items-center gap-2">
                        <Button disabled={files.length === 0}
                                onClick={() => { if (files.length > 0) { verifyMultiplePdfs(files, t).then(results => setValidationResults(results)) } }}
                                className="bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-600 text-white font-semibold dark:bg-emerald-700 dark:hover:bg-emerald-600 dark:focus:ring-emerald-500 px-2 py-2 rounded disabled:bg-gray-200 disabled:text-gray-400">
                            <CheckCircle className="h-5 w-5"/>
                            {t("Valideaza")}
                            {files.length > 0 && <span className="font-medium">({files.length})</span>}
                        </Button>

                        <Button onClick={handleSign} disabled={files.length === 0 || !useSessionAuthStore.getState().loggedIn}
                                className="bg-sky-600 hover:bg-sky-700 focus:ring-sky-600 text-white font-semibold dark:bg-sky-500 dark:hover:bg-sky-600 dark:focus:ring-sky-600 px-2 py-2 rounded disabled:text-white disabled:opacity-50">
                            <Signature className="h-5 w-5"/>
                            {t("Semneaza")}
                            {files.length > 0 && <span className="font-medium">({files.length})</span>}
                        </Button>
                    </CardFooter>
                </Card>

                {validationResults.length > 0 && (
                    validationResults.map((fileResult, fileIdx) => (
                        <Card key={fileIdx} className="mt-6 w-[80%] justify-self-center mx-auto -mb-2">
                            <CardHeader className="flex items-center justify-between">
                                <CardTitle className="text-xl font-semibold ">{t("Rezultate validare:")} {fileResult.fileName}</CardTitle>
                                <button onClick={() => { setValidationResults(prev => prev.filter((_, idx) => idx !== fileIdx)); }} className="ml-auto rounded-md p-1 text-red-500 hover:text-red-800 dark:hover:text-red-200"><X className="h-5 w-5" /></button>
                            </CardHeader>
                            <CardContent>
                                <Accordion type="multiple" className="w-full" defaultValue={fileResult.signatures.map((_, idx) => `file-${fileIdx}-item-${idx}`)}>
                                    {fileResult.signatures.map((res, idx) => (
                                        <AccordionItem key={idx} value={`file-${fileIdx}-item-${idx}`} className="rounded-sm border-5 border-transparent mb-2">
                                            <div className="flex items-center justify-between bg-sky-600 px-4 py-2 text-white rounded-tl-md rounded-tr-md border-t-sky-800 border-l-sky-800 border-r-sky-800 border-b-sky-800 border-5">
                                                <div className="flex items-center gap-2">
                                                    {res.valid === true && <CheckCircle className="h-5 w-5 text-emerald-300" />}
                                                    {res.valid === false && <X className="h-5 w-5 text-red-600" />}
                                                    {res.valid === undefined && <AlertTriangle className="h-5 w-5 text-amber-400" />}
                                                    <span>{res.message} {res.cn ? ` – ${res.cn}` : ""}</span>
                                                </div>
                                                {res.valid !== undefined && (
                                                    <AccordionTrigger className="ml-2 h-8 w-8 flex items-center justify-center rounded-md [&[data-state=open]>svg]:rotate-180">
                                                        <ChevronDown className="h-5 w-5 text-white transition-transform duration-200" />
                                                    </AccordionTrigger>
                                                )}
                                            </div>
                                            {res.valid !== undefined && (
                                                <AccordionContent className={`p-3 pt-2 border-4 mb-3 text-base rounded-bl-md rounded-br-md border-t-transparent ${res.valid === true ? "bg-[#e8f5e9] dark:bg-emerald-400/50" : ""} ${res.valid === false ? "bg-[#ffebee] dark:bg-red-700/50" : ""} ${res.valid === undefined ? "bg-[#fff3e0] dark:bg-orange-400/50" : ""} ${res.valid === true ? "dark:border-emerald-300/90 border-emerald-500/50" : ""} ${res.valid === false ? "dark:border-red-700/50 border-red-500" : ""} ${res.valid === undefined ? "dark:border-amber-400/80 border-amber-500/50" : ""}`}>
                                                    <div className="space-y-1 text-sm">
                                                        {res.cn && <div><span className="font-bold">CN:</span> {res.cn}</div>}
                                                        {res.org && <div><span className="font-bold"> {t("Organizație:")}</span> {res.org}</div>}
                                                        {res.signingTime && <div><span className="font-bold"> {t("Data semnării:")}</span> {res.signingTime}</div>}
                                                        {res.algo && <div><span className="font-bold"> {t("Algoritm:")}</span> {res.algo}</div>}
                                                        {res.issuer && <div><span className="font-bold"> {t("Emitent:")}</span> {res.issuer}</div>}
                                                    </div>
                                                </AccordionContent>
                                            )}
                                        </AccordionItem>
                                    ))}
                                </Accordion>
                            </CardContent>
                        </Card>
                    ))
                )}
            </div>

            <Dialog open={isSelectCertOpen} onOpenChange={setIsSelectCertOpen}>
                <DialogContent className="w-[82vw] sm:w-[72vw] max-w-[420px] p-0 overflow-hidden flex flex-col">
                    <DialogHeader className="px-5 pt-5 pb-3 mb-3">
                        <DialogTitle className="text-lg sm:text-xl text-center">{t("Alegeți certificatul pentru semnare")}</DialogTitle>
                    </DialogHeader>
                    <div className="px-5 pb-2">
                        <div className="space-y-2">
                            <label className="ml-2 text-base text-muted-foreground"> {t("Certificat")}</label>
                            <Select value={selectedCertId ?? undefined} onValueChange={(val) => { setSelectedCertId(val); const cert = certs.find((c) => c.id === val); if (!cert) { setSelectedCertPem(null); setSelectedCertFirstLogin(null); setWrongPinCount(0); setEnablePinReset(false); sessionStorage.removeItem("selectedCertSubject"); return; } setSelectedCertFirstLogin(cert.firstLogin); setSelectedCertPem(cert.pem); sessionStorage.setItem("selectedCertSubject", cert.subject); setPin(""); setPinError(null); setWrongPinCount(0); setEnablePinReset(false); }}>
                                <SelectTrigger className="w-full min-h-[4.6rem] h-auto py-2 items-start"><SelectValue placeholder={t("Selectați un certificat")} className="whitespace-normal text-left leading-snug"/></SelectTrigger>
                                <SelectContent className="w-[--radix-select-trigger-width] max-h-80">
                                    {certs.map((c, index) => (
                                        <SelectItem key={c.id} value={c.id} className={cn("py-3 pr-8 pl-3 whitespace-normal break-words leading-snug", c.firstLogin ? "bg-yellow-100 dark:bg-yellow-900/30" : "bg-green-100 dark:bg-green-900/30")}>
                                            <div className="grid grid-cols-[20px_1fr] gap-2 items-center">
                                                <div className="flex items-center justify-center h-full"><span className="text-sm font-bold text-foreground">{index + 1}</span></div>
                                                <div className="space-y-1 text-xs text-muted-foreground text-left">
                                                    <div><span className="font-medium text-foreground">{t("Subiect:")}</span> {c.subject}</div>
                                                    <div><span className="font-medium text-foreground">{t("Emitent:")}</span> {c.issuer}</div>
                                                    <div><span className="font-medium text-foreground">{t("Valabilitate:")}</span>{" "}{fmt(c.validFrom)} – {fmt(c.validTo)}</div>
                                                </div>
                                            </div>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        {selectedCertId && (<>{selectedCertFirstLogin === false ? (<div className="mt-4 space-y-2"><label className="ml-1 text-base text-muted-foreground">PIN</label><div className="relative w-full"><Input type={showPin ? "text" : "password"} placeholder={t("Introduceți PIN-ul")} value={pin} onChange={(e) => { const v = e.target.value; setPin(v); if (pinError) setPinError(null); }} className={cn(pinError ? "border-destructive focus-visible:ring-destructive" : "")}/>{(wrongPinCount === 0) && (<button type="button" onClick={() => { setResetPinOpen(true); setIsSelectCertOpen(false); setIsSelectCertOpen(true); setPinError(null); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-primary whitespace-nowrap border border-primary rounded-md px-2 py-1 bg-primary/10 hover:no-underline">{t("Reset PIN")}</button>)}</div>{pinError && (<p className="text-xs text-destructive">{pinError}</p>)}</div>) : selectedCertFirstLogin === true ? (<div className="mt-4 mb-4 font-bold text-center text-base text-muted-foreground">{t("Acest certificat trebuie activat.")}</div>) : null}</>)}
                    </div>
                    <DialogFooter className="px-5 pb-5 justify-between items-center flex-col sm:flex-row">
                        <div className="flex items-center gap-2 mt-2 mb-4">{selectedCertId && (!selectedCertFirstLogin) && (<><Switch id="show-pin" checked={showPin} onCheckedChange={setShowPin}/><Label htmlFor="show-pin" className="cursor-pointer text-sm">{t("Afiseaza PIN")}</Label></>)}</div>
                        <div className="flex items-center gap-2">
                            <Button variant="outline" onClick={() => { setIsSelectCertOpen(false); sessionStorage.removeItem("selectedCertSubject"); sessionStorage.removeItem("selectedCertPem"); setSelectedCertId(null); setPin(""); setWrongPinCount(0); setEnablePinReset(false); }}>{t("Înapoi")}</Button>
                            <Button onClick={async () => { if (!selectedCertId || !selectedCert) return; if(selectedCert?.firstLogin === false) { if (!(/^\d+$/.test(pin) || /^.{4,32}$/.test(pin))) { setPinError(t("Valoare invalidă. Introduceți un PIN (4–8 cifre) sau text (4–32 caractere).")); return; } } const pem = selectedCert?.pem; if (!pem) { setPinError(t("Certificatul selectat nu este disponibil.")); return; } try { if(selectedCert?.firstLogin === false) { setIsCheckingPin(true); setPinError(null); sessionStorage.setItem("isNewCert", "false"); sessionStorage.removeItem("newSetPin"); const result = await checkPin(pem, pin, t); if (result.code !== 0) { setPinError(result.message ?? t("Eroare la verificarea PIN-ului.")); if (result.code === 224) { setWrongPinCount(prev => { const next = prev + 1; if (next >= 3) setEnablePinReset(true); return next; }); } return; } setWrongPinCount(0); setEnablePinReset(false); setIsSelectCertOpen(false); } if (selectedCert.firstLogin) { setIsAgreementOpen(true); } else { setIsPreviewOpen(true); } } catch (e: any) { setPinError(e?.message || t("Eroare la validarea PIN-ului.")); } finally { setIsCheckingPin(false); } }} disabled={!selectedCertId}>{isCheckingPin ? t("Verific...") : t("Continua")}</Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <AgreementDialog open={isAgreementOpen} onOpenChange={(open) => { queueMicrotask(() => setIsAgreementOpen(open)); }} onConfirmSign={async () => { queueMicrotask(() => setIsAgreementOpen(false)); setTimeout(() => setIsPreviewOpen(true), 150); }} selectedCertId={selectedCertId} isSigning={isSigning} tc={tc} gdpr={gdpr} />

            <Dialog open={isPreviewOpen} onOpenChange={(open) => setIsPreviewOpen(open)}>
                <DialogContent className="w-[94vw] max-w-[600px] sm:w-[92vw] p-0 overflow-hidden flex flex-col items-center justify-center mx-auto">
                    <DialogHeader className="px-6 pt-6"><DialogTitle className="text-xl text-center">{t("Previzualizare document")}</DialogTitle></DialogHeader>
                    <div className="px-6 pb-4 flex justify-center ">
                        {files.length ? (<PdfPreview file={files[0]} onPlaceChange={(val) => setSignaturePlacement(val)} textColor={isWhiteText ? "white" : "black"} includeImage={includeImage} />) : (<div className="text-sm text-muted-foreground">{t("Nu există fișier de previzualizat.")}</div>)}
                    </div>
                    <DialogFooter className="px-6 pb-6 gap-2 sm:gap-0 ml-0 sm:-ml-6 flex-col sm:flex-row items-center">
                        <div className="w-full px-6 pb-2">
                            <div className="flex items-center gap-3 mb-2"><Switch id="toggle-text-color" checked={isWhiteText} onCheckedChange={setIsWhiteText} /><Label htmlFor="toggle-text-color" className="cursor-pointer">{t("Text alb în caseta de semnătură")}</Label></div>
                            <div className="flex items-center gap-3"><Switch id="toggle-include-image" checked={includeImage} onCheckedChange={setIncludeImage} /><Label htmlFor="toggle-include-image" className="cursor-pointer">{t("Afisare logo")}</Label></div>
                        </div>
                        <div className="flex items-center gap-3">
                            <Button variant="outline" onClick={() => { setIsPreviewOpen(false); refreshContext(false, t); }}>{t("Inchide")}</Button>
                            <Button onClick={async () => { if (!selectedCertId) { alert(t("Alegeți un certificat înainte de semnare.")); return; } setIsSelectCertOpen(false); setIsAgreementOpen(false); setIsPreviewOpen(false); await handleConfirmSign(); const docsStr = sessionStorage.getItem("docs"); if (docsStr) { try { const docs = JSON.parse(docsStr); if (docs.tc || docs.gdpr) { setDocsToDownload({ tc: docs.tc, gdpr: docs.gdpr }); setShowDocsDownloadDialog(true); return; } } catch (e) {} } }} disabled={isSigning}>{isSigning ? t("Se semnează...") : t("Semnați")}</Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <AlertDialog open={showDocsDownloadDialog} onOpenChange={setShowDocsDownloadDialog}>
                <AlertDialogContent className="w-[90vw] max-w-[360px] p-6">
                    <AlertDialogHeader><AlertDialogTitle className="text-lg text-center font-semibold mb-2">{t("Descărcare documente")}</AlertDialogTitle><hr className=" mb-2 border-t border-foreground/20 w-full"/></AlertDialogHeader>
                    <div className="space-y-3 text-left">
                        {docsToDownload.tc && (<div className="flex items-center justify-between"><span className="text-sm font-medium text-foreground">{t("Termeni și Condiții")}</span><Button size="sm" onClick={() => { const tc = docsToDownload.tc; if (!tc) return; const bytes = Uint8Array.from(atob(tc), (c) => c.charCodeAt(0)); const blob = new Blob([bytes], {type: "application/pdf"}); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = t("Termeni_si_Conditii.pdf"); document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); document.body.removeChild(a); }, 1000); }}>{t("Descărcare")}</Button></div>)}
                        {docsToDownload.gdpr && (<div className="flex items-center justify-between"><span className="text-sm font-medium text-foreground">{t("Acord GDPR")}</span><Button size="sm" onClick={() => { const gdpr = docsToDownload.gdpr; if (!gdpr) return; const bytes = Uint8Array.from(atob(gdpr), (c) => c.charCodeAt(0)); const blob = new Blob([bytes], {type: "application/pdf"}); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = t("Acord_GDPR.pdf"); document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); document.body.removeChild(a); }, 1000); }}>{t("Descărcare")}</Button></div>)}
                        <hr className="mt-8 -mb-5 border-t border-foreground/20 w-full"/>
                    </div>
                    <AlertDialogFooter className="mt-4"><AlertDialogCancel onClick={async () => { setShowDocsDownloadDialog(false); await refreshContext(false, t); sessionStorage.removeItem("docs"); }}>{t("Închide")}</AlertDialogCancel></AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <ResetPinFlow open={resetPinOpen} onOpenChange={setResetPinOpen} t={t} certPem={selectedCertPem} onDone={(ok, message) => { setIsSelectCertOpen(false); setPinError(null); }} />
        </div>
    );
}

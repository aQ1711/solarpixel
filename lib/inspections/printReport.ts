/**
 * Prints the inspection report. The browser names a saved PDF after the page
 * title, so the title is set to the report id for the moment of printing, and
 * put back afterwards. Result: "Solar-Pixel-Inspection-Report-INS-XXXXXXXXXX.pdf".
 */
export function printReport(ticketCode: string): void {
  const original = document.title;
  const restore = () => {
    document.title = original;
    window.removeEventListener("afterprint", restore);
  };
  document.title = `Solar-Pixel-Inspection-Report-${ticketCode}`;
  window.addEventListener("afterprint", restore);
  window.print();
  // Some browsers do not fire afterprint; the title is restored shortly in any case.
  setTimeout(restore, 4000);
}

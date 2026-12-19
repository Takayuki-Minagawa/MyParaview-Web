import { expect, test } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

const CASES = [
  {
    name: "VTP",
    fixture: path.resolve(here, "../../backend/tests/data/sample_surface.vtp"),
    filename: "sample_surface.vtp",
    cellArray: "cell_id",
    cellValue: /^[0-3]\.000000$/,
  },
  {
    name: "VTU",
    fixture: path.resolve(here, "../../backend/tests/data/sample_unstructured.vtu"),
    filename: "sample_unstructured.vtu",
    cellArray: "region",
    cellValue: /^7\.000000$/,
  },
] as const;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("pvweb-language", "en"));
});

for (const scenario of CASES) {
  test(`clip, probe, and distance operate on ${scenario.name}`, async ({ page }) => {
    await page.goto("/");
    const projectName = `interactive-${scenario.name.toLowerCase()}-${Date.now()}`;
    await page.getByPlaceholder("New project name").fill(projectName);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(
      page.getByLabel("Project", { exact: true }).locator("option:checked"),
    ).toHaveText(projectName);
    const upload = page.getByLabel("Upload a single file");
    await expect(upload).toBeEnabled();
    await upload.setInputFiles(scenario.fixture);

    const datasetRow = page.locator(".dataset-select-button").filter({
      hasText: scenario.filename,
    });
    await expect(datasetRow.getByText("Ready")).toBeVisible({ timeout: 20_000 });
    const canvas = page.locator(".viewer-canvas canvas");
    await expect(canvas).toBeVisible({ timeout: 20_000 });
    // The X-normal plane is edge-on in the initial view, so its origin cannot
    // intersect the viewing ray. An oblique view permits a real widget drag.
    await page.getByRole("button", { name: "Iso", exact: true }).click();
    const box = await canvas.boundingBox();
    if (!box) throw new Error("VTK canvas did not expose a bounding box");
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    const clip = page.getByRole("button", { name: "Clip", exact: true });
    await clip.click();
    await expect(clip).toHaveAttribute("aria-pressed", "true");
    const beforeDrag = await canvas.screenshot();
    await page.mouse.move(center.x, center.y);
    // Wait for asynchronous picking and ensure this grabs the plane origin,
    // rather than accidentally rotating the camera around an unpicked widget.
    await expect(page.locator(".viewer-canvas")).toHaveCSS("cursor", "crosshair");
    await page.mouse.down();
    await expect(page.locator(".viewer-canvas")).toHaveCSS("cursor", "grabbing");
    await page.mouse.move(center.x + 28, center.y + 14, { steps: 5 });
    await page.mouse.up();
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.85);
    await expect.poll(async () => !(await canvas.screenshot()).equals(beforeDrag)).toBe(true);

    const probe = page.getByRole("button", { name: "Probe", exact: true });
    await probe.click();
    await page.getByRole("button", { name: "Front", exact: true }).click();
    const probeBox = await canvas.boundingBox();
    if (!probeBox) throw new Error("VTK canvas did not expose a bounding box after Front view");
    const modelPoint = {
      x: probeBox.x + probeBox.width * 0.4,
      y: probeBox.y + probeBox.height / 2,
    };
    await page.mouse.click(modelPoint.x, modelPoint.y);
    const tooltip = page.locator(".probe-tooltip");
    await expect(tooltip).toBeVisible({ timeout: 10_000 });
    const cellValue = tooltip.locator("dl > div").filter({
      hasText: `cell · ${scenario.cellArray}`,
    }).locator("dd");
    await expect(cellValue).toHaveText(scenario.cellValue);

    await page.getByRole("button", { name: "Distance", exact: true }).click();
    await page.mouse.move(center.x - 40, center.y, { steps: 4 });
    await page.mouse.click(center.x - 40, center.y);
    await page.mouse.move(center.x + 40, center.y, { steps: 4 });
    await page.mouse.click(center.x + 40, center.y);
    const readout = page.locator(".measurement-readout");
    await expect(readout).toContainText("Distance:", { timeout: 10_000 });
    const distance = Number(/Distance:\s*([-+\d.eE]+)/.exec((await readout.textContent()) ?? "")?.[1]);
    expect(distance).toBeGreaterThan(0);
    await expect(page.locator(".error-banner")).toHaveCount(0);
  });
}

test("bounding box outline and spreadsheet data inspector work on VTU", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const projectName = `inspector-${Date.now()}`;
  await page.getByPlaceholder("New project name").fill(projectName);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByLabel("Upload a single file").setInputFiles(CASES[1].fixture);
  await expect(
    page.locator(".dataset-select-button").filter({ hasText: CASES[1].filename }).getByText("Ready"),
  ).toBeVisible({ timeout: 20_000 });

  const canvas = page.locator(".viewer-canvas canvas");
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Iso", exact: true }).click();

  const beforeOutline = await canvas.screenshot();
  const outlineCheckbox = page.getByLabel("Show bounding box outline");
  await outlineCheckbox.check();
  await expect.poll(async () => !(await canvas.screenshot()).equals(beforeOutline)).toBe(true);

  // Undo/Redo tracks outline visibility
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(outlineCheckbox).not.toBeChecked();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(outlineCheckbox).toBeChecked();

  // Open Spreadsheet Data Inspector
  const spreadsheetBtn = page.getByRole("button", { name: "Spreadsheet", exact: true });
  await spreadsheetBtn.click();
  await expect(spreadsheetBtn).toHaveAttribute("aria-pressed", "true");
  const drawer = page.getByRole("region", { name: "Data Inspector (Spreadsheet)" });
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("exterior surface");

  // Sort by temperature and switch to Cells
  await drawer.getByRole("button", { name: "temperature" }).click();
  await expect(drawer.locator("th[aria-sort='ascending']")).toHaveCount(1);
  await drawer.getByRole("button", { name: /Cells \(/ }).click();
  await expect(drawer).toContainText("region");

  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.locator(".error-banner")).toHaveCount(0);
});

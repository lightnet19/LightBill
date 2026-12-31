import { say, type Language } from '@/lib/i18n';
import { tenantLocale } from '@/lib/tenant-zone';
import { formatMoney, toUnits } from '@/lib/money';
import { NextRequest, NextResponse } from 'next/server';
import { subscriberWhere } from '@/lib/hotspot-customer';
import prisma from '@/lib/prisma';
import { periodOf, zonedParts } from '@/lib/time';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

// Helper to run linear regression
function linearRegression(data: { x: number; y: number }[]) {
  const n = data.length;
  if (n === 0) return { slope: 0, intercept: 0 };
  if (n === 1) return { slope: 0, intercept: data[0].y };

  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += data[i].x;
    sumY += data[i].y;
    sumXY += data[i].x * data[i].y;
    sumXX += data[i].x * data[i].x;
  }

  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;

  return { slope, intercept };
}

// Generate simple heuristic narrative commentary
type NarrativeHistory = Parameters<typeof generateHeuristicNarrative>[0];
type NarrativeForecast = Parameters<typeof generateHeuristicNarrative>[1];

function generateHeuristicNarrative(
  history: { monthStr: string; revenue: number; customers: number }[],
  forecast: { monthStr: string; revenue: number; customers: number }[],
  currency: string,
  language: Language,
) {
  if (history.length < 2) {
    return say(language, 'Data historis tidak mencukupi untuk membuat analisis tren. Laporan narasi akan tersedia secara otomatis setelah ISP Anda mengumpulkan data tagihan lunas minimal selama 2 bulan.', 'There is not enough historical data to analyse a trend. The narrative report appears automatically once your ISP has at least 2 months of paid bills.');
  }

  const firstRev = history[0].revenue;
  const lastRev = history[history.length - 1].revenue;
  const growthRate = firstRev > 0 ? ((lastRev - firstRev) / firstRev) * 100 : 0;

  const targetRev = forecast[forecast.length - 1].revenue;
  const targetCust = forecast[forecast.length - 1].customers;

  let trendDirection = say(language, 'meningkat', 'upward');
  if (targetRev < lastRev) {
    trendDirection = say(language, 'menurun', 'downward');
  } else if (targetRev === lastRev) {
    trendDirection = say(language, 'stabil', 'flat');
  }

  return say(language, `Berdasarkan analisis tren data historis ${history.length} bulan terakhir, pertumbuhan total pendapatan Anda menunjukkan kecenderungan yang ${trendDirection}. Pendapatan bulanan tercatat berubah dari ${formatMoney(firstRev, currency)} ke ${formatMoney(lastRev, currency)} (${growthRate.toFixed(1)}% perubahan).

Proyeksi matematika 12 bulan ke depan menunjukkan perkiraan pendapatan bulanan akan menyentuh ${formatMoney(Math.round(targetRev), currency)} dengan perkiraan basis pelanggan aktif mencapai ${Math.round(targetCust)} pelanggan. Direkomendasikan untuk terus meningkatkan kualitas jaringan dan memperketat pemantauan pelanggan berisiko tinggi agar target pertumbuhan ini tercapai dengan optimal.`,
    `Based on the trend of the last ${history.length} months, your total revenue shows ${trendDirection === 'flat' ? 'a flat' : `${trendDirection === 'upward' ? 'an' : 'a'} ${trendDirection}`} trend. Monthly revenue moved from ${formatMoney(firstRev, currency)} to ${formatMoney(lastRev, currency)} (a ${growthRate.toFixed(1)}% change).

The 12-month projection estimates monthly revenue of ${formatMoney(Math.round(targetRev), currency)} with about ${Math.round(targetCust)} active customers. Keep improving network quality and watch high-risk customers closely to reach that target.`);
}

/** Revenue in whole units of the currency, as a language model expects it. */
const inUnits = <T extends { revenue: number }>(rows: T[], currency: string) => rows.map((r) => ({ ...r, revenue: toUnits(r.revenue, currency) }));

// OpenAI API narrative generator
async function generateAiNarrativeOpenAI(apiKey: string, history: NarrativeHistory, forecast: NarrativeForecast, currency: string, language: Language) {
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are an expert financial analyst for an internet service provider (ISP). Write a professional, concise executive summary in ${language === 'en' ? 'English' : 'Indonesian'} (maximum 2 paragraphs) analyzing the growth trend of this ISP. Discuss historical trends, highlight next 12-month projections, highlight risks, and suggest business strategies. Keep it realistic, encouraging, and clear. Revenue is in ${currency}.`,
          },
          {
            role: 'user',
            content: `Historical Data (Past Months):
${JSON.stringify(inUnits(history, currency), null, 2)}

Projected Forecast Data (Next 12 Months):
${JSON.stringify(inUnits(forecast, currency), null, 2)}`,
          },
        ],
        temperature: 0.7,
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI API returned status ${response.status}`);
    }

    const data = await response.json();
    return data.choices[0].message.content.trim();
  } catch (err) {
    console.error('Failed to generate AI narrative with OpenAI:', err);
    return generateHeuristicNarrative(history, forecast, currency, language);
  }
}

// Gemini API narrative generator
async function generateAiNarrativeGemini(apiKey: string, history: NarrativeHistory, forecast: NarrativeForecast, currency: string, language: Language) {
  try {
    // Key in a header, not the URL, so it does not end up in proxy or access logs.
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `You are an expert financial analyst for an internet service provider (ISP). Write a professional, concise executive summary in ${language === 'en' ? 'English' : 'Indonesian'} (maximum 2 paragraphs) analyzing the growth trend of this ISP. Discuss historical trends, highlight next 12-month projections, highlight risks, and suggest business strategies. Keep it realistic, encouraging, and clear. Revenue is in ${currency}.

Historical Data (Past Months):
${JSON.stringify(inUnits(history, currency), null, 2)}

Projected Forecast Data (Next 12 Months):
${JSON.stringify(inUnits(forecast, currency), null, 2)}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.7,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini API returned status ${response.status}`);
    }

    const data = await response.json();
    return data.candidates[0].content.parts[0].text.trim();
  } catch (err) {
    console.error('Failed to generate AI narrative with Gemini:', err);
    return generateHeuristicNarrative(history, forecast, currency, language);
  }
}

// GET: Retrieve actual historical stats and project the next 12 months
export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_ANALYTICS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        churnAlgorithmMode: true,
        churnAiApiKey: true,
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'ISP tidak ditemukan.' }, { status: 404 });
    }

    // 1. Fetch Paid Invoices
    const invoices = await prisma.invoice.findMany({
      where: {
        tenantId: user.tenantId,
        status: 'lunas',
        paidDate: { not: null },
      },
      select: {
        amount: true,
        totalAmount: true,
        paidAmount: true,
        paidDate: true,
        period: true,
      },
    });

    // 2. Fetch Customer activation growth
    const customers = await prisma.customer.findMany({
      where: { ...subscriberWhere, tenantId: user.tenantId },
      select: {
        createdAt: true,
        installDate: true,
      },
    });

    // Group actuals by period (YYYY-MM)
    const monthlyActuals: Record<string, { revenue: number; customers: number }> = {};

    // Base customer counting by installation date
    customers.forEach((c) => {
      // Month of the ISP's time zone, like invoice periods.
      const key = periodOf(zonedParts(c.installDate || c.createdAt, user.timezone));
      if (!monthlyActuals[key]) {
        monthlyActuals[key] = { revenue: 0, customers: 0 };
      }
      monthlyActuals[key].customers += 1;
    });

    // Accumulate total paid invoice amounts by their invoice period
    invoices.forEach((inv) => {
      const key = inv.period; // e.g. "2026-06"
      if (!monthlyActuals[key]) {
        monthlyActuals[key] = { revenue: 0, customers: 0 };
      }
      // What was actually collected (incl. tax and fees), not the base amount.
      monthlyActuals[key].revenue += inv.paidAmount ?? inv.totalAmount ?? inv.amount;
    });

    // Bills paid in advance belong to months that have not happened yet.
    const thisMonth = periodOf(zonedParts(new Date(), user.timezone));
    const sortedPeriods = Object.keys(monthlyActuals).filter((p) => p <= thisMonth).sort();
    
    // Convert customer counts from monthly registration delta to cumulative count
    let cumulativeCustomers = 0;
    const historyData = sortedPeriods.map((period) => {
      cumulativeCustomers += monthlyActuals[period].customers;
      return {
        monthStr: period,
        revenue: monthlyActuals[period].revenue,
        customers: cumulativeCustomers,
      };
    });

    // No history yet: say so. Never chart sample numbers as if they were the
    // ISP's own, and never store a forecast or narrative built on them.
    if (historyData.length === 0) {
      return NextResponse.json({
        history: [],
        forecast: [],
        insufficientData: true,
        narrativeReport: 'Belum ada data pelanggan atau pembayaran untuk dianalisis. Proyeksi akan muncul setelah ada tagihan yang lunas.',
      });
    }

    // 3. Extrapolate Next 12 Months using Linear Regression. The running month is
    // still being collected; counting it as a full one would look like a fall.
    const complete = historyData.filter((d) => d.monthStr < thisMonth);
    const trend = complete.length >= 2 ? complete : historyData;
    // By calendar month, so that a month without any record leaves a gap.
    const monthNo = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5));
    const firstMonth = monthNo(trend[0].monthStr);
    const revReg = linearRegression(trend.map((d) => ({ x: monthNo(d.monthStr) - firstMonth, y: d.revenue })));
    const custReg = linearRegression(trend.map((d) => ({ x: monthNo(d.monthStr) - firstMonth, y: d.customers })));

    const forecastData = [];
    const lastHistoryIndex = historyData.length - 1;
    const lastPeriodParts = historyData[lastHistoryIndex].monthStr.split('-');
    const lastYear = parseInt(lastPeriodParts[0], 10);
    const lastMonth = parseInt(lastPeriodParts[1], 10);

    const lastActualRev = trend[trend.length - 1].revenue;
    const lastActualCust = historyData[lastHistoryIndex].customers;

    for (let i = 1; i <= 12; i++) {
      // Calculate next month/year
      let nextMonth = lastMonth + i;
      let nextYear = lastYear;
      while (nextMonth > 12) {
        nextMonth -= 12;
        nextYear += 1;
      }

      const period = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
      const index = monthNo(period) - firstMonth;

      // Project values using regression formula: y = mx + c
      let projectedRev = revReg.slope * index + revReg.intercept;
      let projectedCust = custReg.slope * index + custReg.intercept;

      // Cap at minimum actual values to prevent negative or flatlining predictions
      projectedRev = Math.max(projectedRev, lastActualRev * 0.8, 0);
      projectedCust = Math.max(projectedCust, lastActualCust, 1);

      forecastData.push({
        monthStr: period,
        revenue: Math.round(projectedRev),
        customers: Math.round(projectedCust),
      });
    }

    const { language } = await tenantLocale(user.tenantId);
    // 4. Generate AI Narrative
    let narrative = '';
    if (tenant.churnAlgorithmMode === 'AI' && tenant.churnAiApiKey) {
      if (tenant.churnAiApiKey.startsWith('sk-')) {
        narrative = await generateAiNarrativeOpenAI(tenant.churnAiApiKey, trend, forecastData, user.currency, language);
      } else {
        narrative = await generateAiNarrativeGemini(tenant.churnAiApiKey, trend, forecastData, user.currency, language);
      }
    } else {
      narrative = generateHeuristicNarrative(trend, forecastData, user.currency, language);
    }

    // Cache the last month's forecast in the database for persistence
    const currentForecastMonth = forecastData[0];
    const parts = currentForecastMonth.monthStr.split('-');
    const projMonth = parseInt(parts[1], 10);
    const projYear = parseInt(parts[0], 10);

    await prisma.financialForecast.upsert({
      where: {
        tenantId_projectedMonth_projectedYear: {
          tenantId: user.tenantId,
          projectedMonth: projMonth,
          projectedYear: projYear,
        },
      },
      update: {
        estimatedRevenue: currentForecastMonth.revenue,
        estimatedCustomers: currentForecastMonth.customers,
        aiNarrativeReport: narrative,
      },
      create: {
        tenantId: user.tenantId,
        projectedMonth: projMonth,
        projectedYear: projYear,
        estimatedRevenue: currentForecastMonth.revenue,
        estimatedCustomers: currentForecastMonth.customers,
        aiNarrativeReport: narrative,
      },
    });

    return NextResponse.json({
      history: historyData,
      forecast: forecastData,
      narrativeReport: narrative,
    });
  } catch (error) {
    return serverError(error, 'api/analytics/forecasting', 'Terjadi kesalahan internal sistem.');
  }
}

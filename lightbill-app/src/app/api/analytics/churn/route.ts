import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

// Helper to calculate heuristic churn score
type ChurnMetrics = Parameters<typeof calculateHeuristicChurn>[0];

function calculateHeuristicChurn(metrics: {
  hasOnt: boolean;
  rxPower: number | null;
  ontStatus: string | null;
  disconnectCount: number;
  totalDowntimeMinutes: number;
  lateInvoicesCount: number;
  hasUnpaidOverdueInvoice: boolean;
  gangguanTicketsCount: number;
}) {
  let score = 5; // Base risk is 5%
  const factors: string[] = [];

  // 1. Payment history
  if (metrics.lateInvoicesCount > 0) {
    const penalty = Math.min(metrics.lateInvoicesCount * 10, 30);
    score += penalty;
    factors.push(`Telat bayar tagihan (${metrics.lateInvoicesCount}x)`);
  }
  if (metrics.hasUnpaidOverdueInvoice) {
    score += 25;
    factors.push('Ada tagihan aktif yang melewati jatuh tempo');
  }

  // 2. Optical power (if ONT is present)
  if (metrics.hasOnt) {
    if (metrics.ontStatus === 'los' || metrics.ontStatus === 'offline') {
      score += 35;
      factors.push('ONT offline / LOS');
    } else if (metrics.rxPower !== null) {
      if (metrics.rxPower < -28) {
        score += 30;
        factors.push(`Sinyal optik kritikal (${metrics.rxPower} dBm)`);
      } else if (metrics.rxPower < -26) {
        score += 15;
        factors.push(`Sinyal optik lemah (${metrics.rxPower} dBm)`);
      }
    }
  }

  // 3. Disconnects (Crucial for HTB converters since they don't have ONT rxPower)
  if (metrics.disconnectCount > 0) {
    if (metrics.disconnectCount > 10) {
      score += 30;
      factors.push(`Sering terputus (${metrics.disconnectCount}x diskonek dalam 7 hari terakhir)`);
    } else if (metrics.disconnectCount >= 5) {
      score += 15;
      factors.push(`Beberapa kali terputus (${metrics.disconnectCount}x diskonek dalam 7 hari terakhir)`);
    }
  }

  if (metrics.totalDowntimeMinutes > 0) {
    const hours = Math.round(metrics.totalDowntimeMinutes / 60);
    if (hours >= 12) {
      score += 20;
      factors.push(`Total waktu offline tinggi (${hours} jam dalam 7 hari terakhir)`);
    }
  }

  // 4. Complaints
  if (metrics.gangguanTicketsCount > 0) {
    const penalty = Math.min(metrics.gangguanTicketsCount * 10, 25);
    score += penalty;
    factors.push(`Ada komplain gangguan aktif (${metrics.gangguanTicketsCount}x dalam 30 hari terakhir)`);
  }

  // Cap score between 0 and 100
  score = Math.min(Math.max(score, 0), 100);

  return {
    churnRiskScore: score,
    riskFactors: factors,
  };
}

// Helper to call OpenAI API for churn analysis
async function calculateAiChurnOpenAI(apiKey: string, customerName: string, metrics: ChurnMetrics) {
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `You are an expert ISP churn prediction assistant. Analyze the customer metadata and return a JSON object with:
- "churnRiskScore": a number between 0 and 100 representing the churn probability.
- "riskFactors": an array of string reasons for this score.
Return only valid JSON.`,
          },
          {
            role: 'user',
            content: `Analyze churn risk for customer "${customerName}":
${JSON.stringify(metrics, null, 2)}`,
          },
        ],
        temperature: 0.1,
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI API returned status ${response.status}`);
    }

    const data = await response.json();
    const result = JSON.parse(data.choices[0].message.content);
    return {
      churnRiskScore: Number(result.churnRiskScore) || 5,
      riskFactors: Array.isArray(result.riskFactors) ? result.riskFactors : [],
    };
  } catch (err) {
    console.error('Failed to calculate churn with OpenAI, falling back to heuristic:', err);
    return calculateHeuristicChurn(metrics);
  }
}

// Helper to call Gemini API for churn analysis
async function calculateAiChurnGemini(apiKey: string, customerName: string, metrics: ChurnMetrics) {
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `You are an expert ISP churn prediction assistant. Analyze the customer metadata and return a JSON object with:
- "churnRiskScore": a number between 0 and 100 representing the churn probability.
- "riskFactors": an array of string reasons for this score.
Return only valid JSON matching this schema.

Customer "${customerName}" metrics:
${JSON.stringify(metrics, null, 2)}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini API returned status ${response.status}`);
    }

    const data = await response.json();
    const text = data.candidates[0].content.parts[0].text;
    const result = JSON.parse(text);
    return {
      churnRiskScore: Number(result.churnRiskScore) || 5,
      riskFactors: Array.isArray(result.riskFactors) ? result.riskFactors : [],
    };
  } catch (err) {
    console.error('Failed to calculate churn with Gemini, falling back to heuristic:', err);
    return calculateHeuristicChurn(metrics);
  }
}

// GET: Fetch the cached customer churn analytics for the tenant
export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_ANALYTICS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const analytics = await prisma.customerAnalytics.findMany({
    where: {
      customer: {
        tenantId: user.tenantId,
      },
    },
    include: {
      customer: {
        select: {
          name: true,
          phone: true,
          pppoeUser: true,
          status: true,
        },
      },
    },
    orderBy: {
      churnRiskScore: 'desc',
    },
  });

  return NextResponse.json(analytics);
}

// POST: Trigger recalculation for all customers or a single customer
export async function POST(req: NextRequest) {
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
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const { customerId } = body;

    // Fetch customers to analyze
    const customers = await prisma.customer.findMany({
      where: {
        tenantId: user.tenantId,
        status: 'active',
        ...(customerId ? { id: customerId } : {}),
      },
      include: {
        ontDevice: true,
        invoices: {
          orderBy: { createdAt: 'desc' },
          take: 6,
        },
        tickets: {
          where: {
            createdAt: {
              gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // last 30 days
            },
            category: 'GANGGUAN',
          },
        },
        sessionHistories: {
          where: {
            connectedAt: {
              gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // last 7 days
            },
          },
          orderBy: { connectedAt: 'asc' },
        },
      },
    });

    const now = new Date();
    const results = [];

    for (const cust of customers) {
      // 1. Late invoices count
      const lateInvoicesCount = cust.invoices.filter((inv) => inv.paidDate && inv.dueDate && new Date(inv.paidDate) > new Date(inv.dueDate)
      ).length;

      // 2. Overdue unpaid invoice
      const hasUnpaidOverdueInvoice = cust.invoices.some((inv) => inv.status !== 'lunas' && inv.status !== 'batal' && new Date(inv.dueDate) < now
      );

      // 3. Disconnect count & downtime in last 7 days
      let disconnectCount = 0;
      let totalDowntimeMinutes = 0;
      let lastDisconnectTime: Date | null = null;

      cust.sessionHistories.forEach((sess) => {
        if (sess.disconnectedAt) {
          disconnectCount++;
          lastDisconnectTime = new Date(sess.disconnectedAt);
        }
        // Calculate gap to next connection or now if it was the last session and is currently disconnected
        if (sess.connectedAt && lastDisconnectTime) {
          const diffMs = new Date(sess.connectedAt).getTime() - lastDisconnectTime.getTime();
          if (diffMs > 0) {
            totalDowntimeMinutes += diffMs / (1000 * 60);
          }
          lastDisconnectTime = null;
        }
      });

      // If the last session is disconnected and still not reconnected
      const lastSession = cust.sessionHistories[cust.sessionHistories.length - 1];
      if (lastSession && lastSession.disconnectedAt && !lastSession.connectedAt) {
        const diffMs = now.getTime() - new Date(lastSession.disconnectedAt).getTime();
        if (diffMs > 0) {
          totalDowntimeMinutes += diffMs / (1000 * 60);
        }
      }

      // Compile metrics
      const metrics = {
        hasOnt: !!cust.ontDevice,
        rxPower: cust.ontDevice?.rxPower || null,
        ontStatus: cust.ontDevice?.status || null,
        disconnectCount,
        totalDowntimeMinutes: Math.round(totalDowntimeMinutes),
        lateInvoicesCount,
        hasUnpaidOverdueInvoice,
        gangguanTicketsCount: cust.tickets.length,
      };

      // Run algorithm based on settings
      let calcResult;
      if (tenant.churnAlgorithmMode === 'AI' && tenant.churnAiApiKey) {
        if (tenant.churnAiApiKey.startsWith('sk-')) {
          calcResult = await calculateAiChurnOpenAI(tenant.churnAiApiKey, cust.name, metrics);
        } else {
          calcResult = await calculateAiChurnGemini(tenant.churnAiApiKey, cust.name, metrics);
        }
      } else {
        calcResult = calculateHeuristicChurn(metrics);
      }

      // Save/Upsert result
      await prisma.customerAnalytics.upsert({
        where: { customerId: cust.id },
        update: {
          churnRiskScore: calcResult.churnRiskScore,
          riskFactors: JSON.stringify(calcResult.riskFactors),
          lastCalculatedAt: now,
        },
        create: {
          customerId: cust.id,
          churnRiskScore: calcResult.churnRiskScore,
          riskFactors: JSON.stringify(calcResult.riskFactors),
          lastCalculatedAt: now,
        },
      });

      results.push({
        customerId: cust.id,
        name: cust.name,
        ...calcResult,
      });
    }

    return NextResponse.json({
      success: true,
      count: results.length,
      results,
    });
  } catch (error) {
    return serverError(error, 'api/analytics/churn', 'Internal Server Error');
  }
}

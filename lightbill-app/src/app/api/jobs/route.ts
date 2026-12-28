import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { serverError } from '@/lib/http';

/** A coordinate typed into the form, or null when it is not a number. */
const coordinate = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
};

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_JOBS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    // Staff without MANAGE_JOBS only see jobs assigned to them.
    const staffId = can(user, Action.MANAGE_JOBS)
      ? searchParams.get('staffId') || undefined
      : user.id;
    const status = searchParams.get('status') || undefined;

    const jobs = await prisma.technicianJob.findMany({
      where: {
        tenantId: user.tenantId,
        staffId: staffId ? staffId : undefined,
        status: status ? status : undefined,
      },
      include: {
        staff: {
          select: { id: true, name: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({
      success: true,
      jobs,
    });
  } catch (error) {
    console.error('Error fetching jobs:', error);
    return serverError(error, 'api/jobs', 'Gagal memuat daftar tugas.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_JOBS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { action = 'create', id, staffId, title, description, type, lat, lng, address, notes, photoUrl, status } = body;

    if ((action === 'create' || action === 'delete') && !can(user, Action.MANAGE_JOBS)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    if (action === 'create') {
      if (type && !JOB_TYPES.includes(type)) {
        return NextResponse.json({ success: false, error: 'Tipe tugas tidak dikenal.' }, { status: 400 });
      }
      if (!staffId || !title || !type) {
        return NextResponse.json(
          { success: false, error: 'Teknisi, judul, dan tipe tugas harus diisi.' },
          { status: 400 }
        );
      }

      // Only this ISP's own technicians: a job (with the customer's address)
      // must not be handed to another ISP's staff.
      if (!(await prisma.staff.findFirst({ where: { id: staffId, tenantId: user.tenantId }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: 'Teknisi tidak ditemukan.' }, { status: 404 });
      }

      const job = await prisma.technicianJob.create({
        data: {
          tenantId: user.tenantId,
          staffId,
          title,
          description,
          type,
          status: 'pending',
          lat: coordinate(lat),
          lng: coordinate(lng),
          address: address || null,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'create_job',
          detail: `Membuat tugas baru: "${title}" untuk teknisi ID: ${staffId}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Tugas sukses dibuat dan ditugaskan.',
        job,
      });
    }

    if (action === 'update_status') {
      if (!id || !status) {
        return NextResponse.json(
          { success: false, error: 'ID tugas dan status baru harus diisi.' },
          { status: 400 }
        );
      }

      if (!JOB_STATUSES.includes(status)) {
        return NextResponse.json({ success: false, error: 'Status tugas tidak dikenal.' }, { status: 400 });
      }
      const updateData: Prisma.TechnicianJobUpdateInput = { status };
      
      if (status === 'completed') {
        updateData.completedAt = new Date();
        if (notes) updateData.notes = notes;
        if (photoUrl) updateData.photoUrl = photoUrl;
      } else {
        updateData.completedAt = null; // a reopened job is not finished
      }

      const existingJob = await prisma.technicianJob.findFirst({ where: { id, tenantId: user.tenantId } });
      if (!existingJob) {
        return NextResponse.json({ success: false, error: 'Tugas tidak ditemukan.' }, { status: 404 });
      }
      if (existingJob.staffId !== user.id && !can(user, Action.MANAGE_JOBS)) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }

      const job = await prisma.technicianJob.update({
        where: { id: existingJob.id },
        data: updateData,
        // Never send password hashes or 2FA secrets to the client.
        include: { staff: { select: { id: true, name: true, username: true, role: true } } },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'update_job_status',
          detail: `Tugas "${job.title}" diubah statusnya menjadi: ${status} oleh ${user.name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Sukses mengubah status tugas menjadi "${status}".`,
        job,
      });
    }

    if (action === 'delete') {
      if (!id) {
        return NextResponse.json(
          { success: false, error: 'ID tugas harus diisi.' },
          { status: 400 }
        );
      }

      const existing = await prisma.technicianJob.findFirst({ where: { id, tenantId: user.tenantId } });
      if (!existing) {
        return NextResponse.json({ success: false, error: 'Tugas tidak ditemukan.' }, { status: 404 });
      }
      const deleted = await prisma.technicianJob.delete({
        where: { id: existing.id },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'delete_job',
          detail: `Menghapus tugas teknisi: "${deleted.title}"`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses menghapus tugas.',
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error modifying jobs:', error);
    return serverError(error, 'api/jobs', 'Gagal memproses data tugas.');
  }
}

const JOB_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'];
const JOB_TYPES = ['install', 'repair', 'maintenance'];

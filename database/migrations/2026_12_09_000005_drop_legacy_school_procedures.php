<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    private const PROCEDURES = [
        'check_exam_clash',
        'mark_overdue_charges',
        'recalc_account',
        'recalc_charge',
        'recalc_class_count',
        'recalc_payroll',
    ];

    public function up(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            return;
        }

        foreach (self::PROCEDURES as $procedure) {
            DB::unprepared("DROP PROCEDURE IF EXISTS `{$procedure}`");
        }
    }

    public function down(): void
    {
        // Dropped routine definitions cannot be recreated safely by a rollback.
    }
};

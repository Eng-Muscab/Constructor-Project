<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class WorkActivity extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'project_id',
        'work_category_id',
        'parent_id',
        'code',
        'name',
        'description',
        'unit',
        'planned_quantity',
        'planned_start_date',
        'planned_end_date',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'planned_quantity' => 'decimal:4',
            'planned_start_date' => 'date',
            'planned_end_date' => 'date',
        ];
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(WorkCategory::class, 'work_category_id');
    }
}

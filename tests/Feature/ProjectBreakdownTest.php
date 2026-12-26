<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class ProjectBreakdownTest extends TestCase
{
    use RefreshDatabase;

    private Company $company;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Breakdown Co', 'code' => 'BRK-TEST']);
        $this->project = $this->makeProject($this->company, 'Zope', 100000);
        $this->signIn(['view projects', 'edit projects', 'create construction expenses', 'edit construction expenses', 'approve construction expenses']);
    }

    public function test_each_project_gets_three_sections_with_a_40_60_budget_split(): void
    {
        $this->getJson($this->url('breakdown'))->assertOk()
            ->assertJsonCount(3, 'data.sections')
            ->assertJsonPath('data.sections.0.code', 'structural')
            ->assertJsonPath('data.sections.0.allocated_amount', 40000)
            ->assertJsonPath('data.sections.1.code', 'finishing')
            ->assertJsonPath('data.sections.1.allocated_amount', 60000)
            ->assertJsonPath('data.sections.2.code', 'other')
            ->assertJsonPath('data.sections.2.allocated_amount', 0);

        $this->getJson($this->url('breakdown'))->assertOk()->assertJsonCount(3, 'data.sections');
        $this->assertSame(3, DB::table('project_sections')->count());
    }

    public function test_split_must_total_100_and_amounts_add_up_to_the_contract(): void
    {
        $this->project->update(['contract_amount' => 100.01]);
        $ids = array_column($this->sections(), 'id');
        $split = fn (array $percents) => ['sections' => array_map(
            fn ($id, $percent) => ['id' => $id, 'budget_percent' => $percent], $ids, $percents
        )];

        $this->putJson($this->url('sections'), $split([40, 10, 60]))->assertStatus(422);
        $this->putJson($this->url('sections'), ['sections' => [['id' => $ids[0], 'budget_percent' => 100]]])->assertStatus(422);

        $sections = $this->putJson($this->url('sections'), $split([33.33, 33.33, 33.34]))->assertOk()->json('data.sections');
        $this->assertSame(100.01, round(array_sum(array_column($sections, 'allocated_amount')), 2));
    }

    public function test_sections_start_with_their_parts_and_floors_follow_the_project(): void
    {
        $names = fn (array $items) => array_column($items, 'name');
        [$structural, $finishing, $other] = $this->sections();
        $this->assertSame(['Faryamo', 'Feyrole', 'Material'], $names($structural['items']));
        $this->assertSame(['Tubiste', 'Korontiste', 'Fuundi B', 'Fuundi S', 'Batuuto', 'Mutuleeliste', 'Rinjiile', 'Material'], $names($finishing['items']));
        $this->assertSame([], $other['items']);
        $this->assertSame([], $structural['items'][0]['children']);

        $this->project->forceFill(['floors' => 12])->save();
        [$faryamo, $feyrole, $material] = $this->sections()[0]['items'];
        $this->assertSame(['1st Floor', '2nd Floor', '3rd Floor', '4th Floor'], array_slice($names($faryamo['children']), 0, 4));
        $this->assertSame('11th Floor', $feyrole['children'][10]['name']);
        $this->assertCount(12, $feyrole['children']);
        $this->assertSame([], $material['children']);

        // Fewer floors: empty ones go, one with a cost stays.
        $item = '/api/v1/construction/project-items/';
        $this->patchJson($item . $faryamo['children'][7]['id'], ['name' => 'Renamed', 'planned_amount' => 700])->assertOk()->assertJsonPath('data.name', '8th Floor');
        $this->project->forceFill(['floors' => 2])->save();
        $this->assertSame(['1st Floor', '2nd Floor', '8th Floor'], $names($this->sections()[0]['items'][0]['children']));
        $this->assertSame(['1st Floor', '2nd Floor'], $names($this->sections()[0]['items'][1]['children']));

        $reason = ['reason' => 'Entered twice by mistake'];
        $this->deleteJson($item . $faryamo['id'], $reason)->assertStatus(409);
        $this->deleteJson($item . $faryamo['children'][0]['id'], $reason)->assertStatus(409);

        // An added part comes before Material.
        $this->postJson($this->url('items'), ['project_section_id' => $finishing['id'], 'type' => 'work', 'name' => 'Painting'])->assertCreated();
        $this->assertSame(['Tubiste', 'Korontiste', 'Fuundi B', 'Fuundi S', 'Batuuto', 'Mutuleeliste', 'Rinjiile', 'Painting', 'Material'], $names($this->sections()[1]['items']));

        // The project can still be deleted with everything in its breakdown.
        $this->signIn(['view projects', 'delete projects']);
        $this->deleteJson("/api/v1/construction/projects/{$this->project->id}", $reason)->assertNoContent();
        $this->assertSame(0, DB::table('project_items')->count());
    }

    public function test_progress_adds_up_from_floors_to_the_project(): void
    {
        $this->project->forceFill(['floors' => 3])->save();
        $item = '/api/v1/construction/project-items/';
        $set = fn (array $row, int $progress) => $this->patchJson($item . $row['id'], ['progress' => $progress])->assertOk();
        [$faryamo, $feyrole, $material] = $this->sections()[0]['items'];
        $this->patchJson($item . $faryamo['children'][0]['id'], ['progress' => 101])->assertStatus(422);

        foreach ($faryamo['children'] as $floor) {
            $set($floor, 100);
        }
        $set($feyrole['children'][0], 50);
        $this->assertNull($material['progress']);

        $data = $this->getJson($this->url('breakdown'))->json('data');
        $this->assertSame([100, 16, null], array_column($data['sections'][0]['items'], 'progress'));
        $this->assertSame(58, $data['sections'][0]['progress']); // (100 + 16.67) / 2
        $this->assertSame(0, $data['sections'][1]['progress']); // its trades have no work done yet
        $this->assertSame(23, $data['progress']); // 40% of the budget x 58.33%; finishing has not started

        // Work inside a floor replaces the floor's own percent, and a floor with progress is never removed.
        $this->postJson($this->url('items'), ['project_section_id' => $data['sections'][0]['id'], 'parent_id' => $faryamo['children'][2]['id'], 'type' => 'work', 'name' => 'Columns'])->assertCreated();
        $this->assertSame(66, $this->sections()[0]['items'][0]['progress']);
        $this->project->forceFill(['floors' => null])->save();
        $this->assertCount(3, $this->sections()[0]['items'][0]['children']);
        $this->assertCount(1, $this->sections()[0]['items'][1]['children']);
    }

    public function test_summary_shows_profit_or_loss_only_to_those_who_may_see_all_the_money(): void
    {
        $company = $this->company->id;
        $row = fn (string $table, array $values) => DB::table($table)->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
        $category = $row('expense_categories', ['company_id' => $company, 'name' => 'Site', 'code' => 'SITE']);
        foreach ([['approved', 'USD', 1000], ['paid', 'USD', 500], ['pending', 'USD', 70], ['rejected', 'USD', 9000], ['approved', 'EUR', 40]] as $index => [$status, $currency, $amount]) {
            $row('construction_expenses', ['company_id' => $company, 'project_id' => $this->project->id, 'expense_category_id' => $category, 'expense_no' => "S-{$index}", 'description' => 'Test', 'amount' => $amount, 'currency_code' => $currency, 'expense_date' => '2026-12-01', 'status' => $status]);
        }
        $row('revenues', ['company_id' => $company, 'project_id' => $this->project->id, 'revenue_no' => 'REV-0001', 'amount' => 4000, 'currency_code' => 'USD', 'revenue_date' => '2026-12-01']);
        $row('revenues', ['company_id' => $company, 'project_id' => $this->makeProject($this->company, 'Second', 10)->id, 'revenue_no' => 'REV-0002', 'amount' => 77, 'currency_code' => 'USD', 'revenue_date' => '2026-12-01']);
        $day = $row('attendance', ['company_id' => $company, 'project_id' => $this->project->id, 'attendance_date' => '2026-12-01']);
        foreach (['present' => 20, 'absent' => 0] as $status => $amount) {
            $employee = $row('employees', ['company_id' => $company, 'employee_no' => $status, 'first_name' => 'A', 'last_name' => 'B', 'hire_date' => '2026-01-01']);
            $row('attendance_details', ['attendance_id' => $day, 'employee_id' => $employee, 'status' => $status, 'amount' => $amount]);
        }

        $this->getJson($this->url('summary'))->assertOk()->assertJsonPath('data.progress', 0)->assertJsonPath('data.finance', null);
        $this->signIn(['view projects', 'view revenues', 'view construction expenses']);
        $this->getJson($this->url('summary'))->assertJsonPath('data.finance', null);

        $this->signIn(['view projects', 'view revenues', 'view construction expenses', 'view payroll periods']);
        $finance = $this->getJson($this->url('summary'))->assertOk()->json('data.finance');
        $this->assertEquals([4000, 96000, 1520, 70, 98480, 2480, 1], [$finance['received_amount'], $finance['to_receive_amount'], $finance['spent_amount'], $finance['pending_expenses_amount'], $finance['left_of_contract'], $finance['profit_amount'], $finance['other_currency_count']]);
        $this->assertSame(['Expenses', 'Wages'], array_column($finance['costs'], 'label'));

        $this->signIn(['view projects'], Company::create(['name' => 'Other', 'code' => 'OTHER-SUM']));
        $this->getJson($this->url('summary'))->assertNotFound();
    }

    public function test_the_material_part_lists_every_material_and_holds_each_one_once(): void
    {
        $add = fn (string $name, array $values = []) => DB::table('materials')->insertGetId($values + ['company_id' => $this->company->id, 'code' => $name, 'name' => $name, 'unit' => 'bag']);
        $steel = $add('Bir');
        $add('Alwaax');
        $add('Old', ['is_active' => false]);
        $add('Foreign', ['company_id' => Company::create(['name' => 'Else', 'code' => 'ELSE'])->id]);

        $this->assertSame([], $this->getJson($this->url('breakdown'))->json('data.materials'));
        $this->signIn(['view projects', 'edit projects', 'view materials']);
        $this->assertSame(['Alwaax', 'Bir'], array_column($this->getJson($this->url('breakdown'))->json('data.materials'), 'name'));

        $section = $this->sections()[0];
        $row = ['project_section_id' => $section['id'], 'parent_id' => $section['items'][2]['id'], 'type' => 'material', 'name' => 'Bir', 'material_id' => $steel, 'quantity' => 5, 'planned_amount' => 90];
        $this->postJson($this->url('items'), $row)->assertCreated();
        $this->postJson($this->url('items'), $row)->assertStatus(409);
        $this->postJson($this->url('items'), ['type' => 'work', 'name' => 'Digging', 'material_id' => null] + $row)->assertStatus(422);
        $this->assertEquals(90, $this->sections()[0]['items'][2]['planned_total']);
    }

    public function test_items_nest_and_parents_total_their_children(): void
    {
        [$structural, $finishing] = $this->sections();
        $add = fn (array $item) => $this->postJson($this->url('items'), $item + ['project_section_id' => $structural['id'], 'type' => 'work']);

        $group = $add(['name' => 'Materials', 'planned_amount' => 999])->assertCreated()->json('data');
        $child = $add(['name' => 'Steel', 'type' => 'material', 'parent_id' => $group['id'], 'planned_amount' => 1500.5])->assertCreated()->json('data');
        $add(['name' => 'Cement', 'type' => 'material', 'parent_id' => $group['id'], 'planned_amount' => 500])->assertCreated();
        $add(['name' => 'Wrong section', 'project_section_id' => $finishing['id'], 'parent_id' => $group['id']])->assertStatus(422);

        $section = $this->sections()[0];
        $this->assertSame(2000.5, $section['planned_amount']);
        $this->assertCount(2, collect($section['items'])->firstWhere('id', $group['id'])['children']);

        $this->patchJson("/api/v1/construction/project-items/{$child['id']}", ['planned_amount' => 100])->assertOk();
        $this->deleteJson("/api/v1/construction/project-items/{$group['id']}", ['reason' => 'Entered twice by mistake'])->assertStatus(409);
        $this->deleteJson("/api/v1/construction/project-items/{$child['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->assertEquals(500, $this->sections()[0]['planned_amount']);
    }

    public function test_only_approved_expenses_count_as_spent_and_sections_must_match_the_project(): void
    {
        $structuralId = $this->sections()[0]['id'];
        $categoryId = DB::table('expense_categories')->insertGetId([
            'company_id' => $this->company->id, 'name' => 'Site', 'code' => 'SITE', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $expense = fn (string $no, array $extra = []) => $this->postJson('/api/v1/construction/construction-expenses', $extra + [
            'project_id' => $this->project->id, 'project_section_id' => $structuralId, 'expense_category_id' => $categoryId,
            'expense_no' => $no, 'description' => 'Test', 'amount' => 250, 'currency_code' => 'USD', 'expense_date' => '2026-12-01',
        ]);

        $approvedId = $expense('E-1')->assertCreated()->json('data.id');
        $expense('E-2')->assertCreated();
        $expense('E-3', ['currency_code' => 'EUR'])->assertCreated();
        $expense('E-4', ['project_section_id' => null])->assertCreated();
        $rejectedId = $expense('E-7')->assertCreated()->json('data.id');
        $this->postJson("/api/v1/construction/construction-expenses/{$approvedId}/decision", ['decision' => 'approved'])->assertOk();
        $this->postJson("/api/v1/construction/construction-expenses/{$rejectedId}/decision", ['decision' => 'rejected'])->assertOk();
        $this->postJson("/api/v1/construction/construction-expenses/{$rejectedId}/decision", ['decision' => 'approved'])->assertStatus(409);

        $this->getJson($this->url('breakdown'))->assertOk()
            ->assertJsonPath('data.sections.0.spent_amount', 250)
            ->assertJsonPath('data.sections.0.pending_amount', 250)
            ->assertJsonPath('data.unassigned_expenses.pending_amount', 250)
            ->assertJsonPath('data.other_currency_expense_count', 1);

        $expense('E-6', ['currency_code' => null])->assertCreated()->assertJsonPath('data.currency_code', 'USD');

        $second = $this->makeProject($this->company, 'Second', 10);
        $expense('E-5', ['project_id' => $second->id])->assertStatus(422);
        $pendingId = DB::table('construction_expenses')->where('expense_no', 'EXP-0002')->value('id');
        $this->patchJson("/api/v1/construction/construction-expenses/{$pendingId}", ['project_id' => $second->id, 'expense_category_id' => $categoryId])
            ->assertOk()->assertJsonPath('data.project_section_id', null);
    }

    public function test_approved_expenses_are_locked_and_deleted_ones_are_not_counted(): void
    {
        [$structural, $finishing] = $this->sections();
        $categoryId = DB::table('expense_categories')->insertGetId([
            'company_id' => $this->company->id, 'name' => 'Site', 'code' => 'SITE', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $id = DB::table('construction_expenses')->insertGetId([
            'company_id' => $this->company->id, 'project_id' => $this->project->id, 'expense_category_id' => $categoryId,
            'expense_no' => 'L-1', 'description' => 'Test', 'amount' => 1200, 'currency_code' => 'USD', 'expense_date' => '2026-12-01',
        ]);
        $patch = fn (array $data) => $this->patchJson("/api/v1/construction/construction-expenses/{$id}", $data + ['expense_category_id' => $categoryId]);
        $other = $this->makeProject($this->company, 'Second', 10);

        $patch(['amount' => 1300])->assertOk();

        foreach (['approved', 'partially_paid', 'paid'] as $status) {
            DB::table('construction_expenses')->where('id', $id)->update(['status' => $status, 'project_section_id' => null]);
            $patch(['amount' => 5000])->assertStatus(409);
            $patch(['currency_code' => 'EUR'])->assertStatus(409);
            $patch(['project_id' => $other->id])->assertStatus(409);
            $patch(['project_id' => null])->assertStatus(409);
            $patch(['project_section_id' => $structural['id']])->assertOk();
            $patch(['project_section_id' => $finishing['id']])->assertStatus(409);
            $patch(['project_section_id' => null])->assertStatus(409);
            $patch(['description' => "Now {$status}", 'amount' => 1300, 'currency_code' => null, 'project_id' => $this->project->id, 'project_section_id' => $structural['id']])
                ->assertOk()->assertJsonPath('data.description', "Now {$status}");
        }

        $this->assertEquals(1300, $this->sections()[0]['spent_amount']);
        DB::table('construction_expenses')->where('id', $id)->update(['deleted_at' => now()]);
        $this->assertEquals(0, $this->sections()[0]['spent_amount']);
    }

    public function test_breakdown_is_company_scoped_and_needs_edit_permission_to_change(): void
    {
        $item = $this->postJson($this->url('items'), ['project_section_id' => $this->sections()[0]['id'], 'type' => 'work', 'name' => 'Foundation'])->json('data');

        $this->signIn(['view projects']);
        $this->getJson($this->url('breakdown'))->assertOk();
        $this->deleteJson("/api/v1/construction/project-items/{$item['id']}", ['reason' => 'Entered twice by mistake'])->assertForbidden();

        $this->signIn(['view projects', 'edit projects'], Company::create(['name' => 'Other', 'code' => 'OTHER-BRK']));
        $this->getJson($this->url('breakdown'))->assertNotFound();
        $this->patchJson("/api/v1/construction/project-items/{$item['id']}", ['name' => 'Hacked'])->assertNotFound();
    }

    public function test_faryamo_and_feyrole_floors_hold_worker_lines_paid_per_square_metre(): void
    {
        $this->project->forceFill(['floors' => 2])->save();
        $item = '/api/v1/construction/project-items/';
        [$faryamo, $feyrole, $material] = $this->sections()[0]['items'];
        $line = ['type' => 'labour', 'parent_id' => $faryamo['children'][0]['id'], 'worker_name' => 'Cali Usta', 'worker_phone' => '0615000000', 'quantity' => 120, 'unit_price' => 2.5, 'payment_status' => 'unpaid'];

        $this->postJson($this->url('items'), ['type' => 'labour'])->assertUnprocessable()
            ->assertJsonValidationErrors(['parent_id', 'worker_name', 'worker_phone', 'quantity', 'unit_price', 'payment_status']);
        $this->postJson($this->url('items'), ['payment_status' => 'owed'] + $line)->assertUnprocessable()->assertJsonValidationErrors(['payment_status']);
        // Only a Faryamo or Feyrole floor takes worker lines; not the part itself or the Material part.
        $this->postJson($this->url('items'), ['parent_id' => $faryamo['id']] + $line)->assertUnprocessable();
        $this->postJson($this->url('items'), ['parent_id' => $material['id']] + $line)->assertUnprocessable();

        $created = $this->postJson($this->url('items'), $line)->assertCreated()->json('data');
        $this->assertSame(['Cali Usta', 'm²', '300.00'], [$created['name'], $created['unit'], $created['planned_amount']]);
        $this->postJson($this->url('items'), ['parent_id' => $faryamo['children'][1]['id'], 'worker_name' => 'Xasan', 'quantity' => 10, 'unit_price' => 3] + $line)->assertCreated();

        [$faryamo] = $this->sections()[0]['items'];
        $this->assertEquals(330, $faryamo['planned_total']);
        $this->assertEquals(['Cali Usta', '0615000000', 2.5, 'unpaid'], array_values(array_intersect_key($faryamo['children'][0]['children'][0], array_flip(['worker_name', 'worker_phone', 'unit_price', 'payment_status']))));
        // A worker line has no progress of its own, so the floor keeps its own percent.
        $this->assertNull($faryamo['children'][0]['children'][0]['progress']);
        $this->assertSame(0, $faryamo['children'][0]['progress']);

        // The Finishing trades (Tubiste, Korontiste, Fuundi B, Fuundi S, Mutuleeliste, Rinjiile) take worker lines per floor the same way.
        $finishingParts = $this->sections()[1]['items'];
        $this->assertCount(2, $finishingParts[0]['children']);
        $this->postJson($this->url('items'), ['parent_id' => $finishingParts[5]['children'][1]['id'], 'quantity' => 40, 'unit_price' => 1.5] + $line)->assertCreated();
        $this->assertEquals(60, $this->sections()[1]['items'][5]['planned_total']);

        // A part is added by name only and works the same way: floors, worker lines, rename, delete once empty.
        $finishingId = $this->sections()[1]['id'];
        $this->postJson($this->url('items'), ['project_section_id' => $finishingId])->assertUnprocessable()->assertJsonValidationErrors(['name']);
        $partId = $this->postJson($this->url('items'), ['project_section_id' => $finishingId, 'name' => 'Daaqadaha', 'quantity' => 9, 'planned_amount' => 500])
            ->assertCreated()->json('data.id');
        $added = collect($this->sections()[1]['items'])->firstWhere('id', $partId);
        $this->assertTrue($added['has_floors']);
        $this->assertEquals(0, $added['planned_amount']);
        $this->assertSame(['1st Floor', '2nd Floor'], array_column($added['children'], 'name'));
        $lineId = $this->postJson($this->url('items'), ['parent_id' => $added['children'][0]['id']] + $line)->assertCreated()->json('data.id');
        $this->patchJson($item . $partId, ['name' => 'Windows', 'planned_amount' => 99])->assertOk()->assertJsonPath('data.name', 'Windows')->assertJsonPath('data.planned_amount', '0.00');
        $this->deleteJson($item . $partId, ['reason' => 'Added to the wrong project'])->assertStatus(409);
        $this->deleteJson($item . $lineId, ['reason' => 'Added to the wrong project'])->assertNoContent();
        $this->deleteJson($item . $partId, ['reason' => 'Added to the wrong project'])->assertNoContent();
        $this->assertSame(0, DB::table('project_items')->where('parent_id', $partId)->count());

        // Editing recalculates the total; a line can move to another floor of the same part, not to Feyrole.
        $this->patchJson($item . $created['id'], ['quantity' => 100, 'payment_status' => 'paid'])->assertOk()
            ->assertJsonPath('data.planned_amount', '250.00')->assertJsonPath('data.payment_status', 'paid');
        $this->patchJson($item . $created['id'], ['parent_id' => $feyrole['children'][0]['id']])->assertUnprocessable();
        $this->patchJson($item . $created['id'], ['parent_id' => $faryamo['children'][1]['id']])->assertOk();
        $this->assertCount(2, $this->sections()[0]['items'][0]['children'][1]['children']);

        $this->deleteJson($item . $created['id'], ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->assertEquals(30, $this->sections()[0]['items'][0]['planned_total']);

        // Another company cannot add to this project's floors.
        $this->signIn(['view projects', 'edit projects'], Company::create(['name' => 'Other', 'code' => 'BRK-OTHER']));
        $this->postJson($this->url('items'), $line)->assertNotFound();
    }

    public function test_materials_are_entered_from_invoices_with_many_rows_and_an_uploaded_file(): void
    {
        [$structural, $finishing, $other] = $this->sections();
        $this->assertSame('Other Expenses', $other['name']);
        $material = $structural['items'][2];
        $invoices = $this->url('material-invoices');
        $item = '/api/v1/construction/project-items/';
        $rows = [['name' => 'Cement', 'category' => 'Concrete', 'quantity' => 10, 'unit_price' => 8.5], ['name' => 'Bir 16 mm', 'category' => '', 'quantity' => 2, 'unit_price' => 100]];

        $this->postJson($invoices, ['parent_id' => $material['id']])->assertUnprocessable()->assertJsonValidationErrors(['invoice_no', 'rows']);
        // Only a Material part takes invoices.
        $this->postJson($invoices, ['parent_id' => $structural['items'][0]['id'], 'invoice_no' => 'INV-1', 'rows' => $rows])->assertUnprocessable();

        $folder = public_path("upload/construction/material-invoices/{$this->project->id}");
        try {
            $created = $this->post($invoices, [
                'parent_id' => $material['id'], 'invoice_no' => ' INV-1 ', 'rows' => $rows,
                'invoice_file' => \Illuminate\Http\UploadedFile::fake()->create('invoice.pdf', 20, 'application/pdf'),
            ], ['Accept' => 'application/json'])->assertCreated()->json('data');
            $this->assertCount(2, $created);
            $this->assertSame(['INV-1', 'INV-1'], array_column($created, 'invoice_no'));
            $this->assertSame(['85.00', '200.00'], array_column($created, 'planned_amount'));
            $this->assertSame(['Concrete', null], array_column($created, 'category'));
            $this->assertSame($created[0]['invoice_file'], $created[1]['invoice_file']);
            $this->assertFileExists(public_path(ltrim($created[0]['invoice_file'], '/')));

            // More rows of the same invoice keep its file.
            $more = $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-1', 'rows' => [$rows[0]]])->assertCreated()->json('data');
            $this->assertSame($created[0]['invoice_file'], $more[0]['invoice_file']);

            $part = $this->sections()[0]['items'][2];
            $this->assertEquals(370, $part['planned_total']);
            $this->assertNull($part['progress']);

            // Editing a row recalculates its total.
            $this->patchJson($item . $created[0]['id'], ['quantity' => 4, 'invoice_no' => 'INV-2', 'category' => 'Cement'])->assertOk()
                ->assertJsonPath('data.planned_amount', '34.00')->assertJsonPath('data.invoice_no', 'INV-2')->assertJsonPath('data.category', 'Cement');
            $this->assertEquals(319, $this->sections()[0]['items'][2]['planned_total']);

            // An invoice has a discount and a tax: the part costs its rows − discount + tax.
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-3', 'rows' => [$rows[1]], 'discount' => 201])
                ->assertUnprocessable()->assertJsonValidationErrors(['discount']);
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-3', 'rows' => [$rows[1]], 'discount' => 20, 'tax' => 9.5])->assertCreated();
            $part = $this->sections()[0]['items'][2];
            $this->assertEquals(319 + 200 - 20 + 9.5, $part['planned_total']);
            $this->assertEquals(['invoice_no' => 'INV-3', 'discount' => 20, 'tax' => 9.5], collect($part['invoices'])->firstWhere('invoice_no', 'INV-3'));
            // More rows of it keep its discount and tax; editing a row can change them for the whole invoice.
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-3', 'rows' => [$rows[0]]])->assertCreated();
            $inv3 = collect($this->sections()[0]['items'][2]['children'])->firstWhere('invoice_no', 'INV-3');
            $this->patchJson($item . $inv3['id'], ['discount' => 5, 'tax' => 0])->assertOk();
            $part = $this->sections()[0]['items'][2];
            $this->assertEquals(['invoice_no' => 'INV-3', 'discount' => 5, 'tax' => 0], collect($part['invoices'])->firstWhere('invoice_no', 'INV-3'));
            $this->assertEquals(319 + 200 + 85 - 5, $part['planned_total']);

            // The finishing Material part takes invoices too; another company cannot add to this project.
            $this->postJson($invoices, ['parent_id' => collect($finishing['items'])->firstWhere('code', 'material')['id'], 'invoice_no' => 'INV-9', 'rows' => [$rows[1]]])->assertCreated();
            $this->signIn(['view projects', 'edit projects'], Company::create(['name' => 'Other', 'code' => 'BRK-INV']));
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'X', 'rows' => $rows])->assertNotFound();
        } finally {
            \Illuminate\Support\Facades\File::deleteDirectory($folder);
        }
    }

    public function test_the_expenses_tab_groups_the_project_expenses_by_category_with_subtotals(): void
    {
        $category = fn (string $name) => DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'name' => $name, 'code' => strtoupper($name), 'created_at' => now(), 'updated_at' => now()]);
        [$fuel, $food] = [$category('Fuel'), $category('Food')];
        $other = $this->makeProject($this->company, 'Elsewhere', 1000);
        foreach ([
            [$fuel, 100, 'USD', 'approved', $this->project->id], [$fuel, 50.5, 'USD', 'pending', $this->project->id],
            [$food, 30, 'USD', 'paid', $this->project->id], [$food, 999, 'USD', 'rejected', $this->project->id],
            [$food, 70, 'EUR', 'approved', $this->project->id], [$fuel, 500, 'USD', 'approved', $other->id],
        ] as $index => [$categoryId, $amount, $currency, $status, $projectId]) {
            DB::table('construction_expenses')->insert(['company_id' => $this->company->id, 'project_id' => $projectId, 'expense_category_id' => $categoryId, 'expense_no' => "E-{$index}", 'description' => 'Test', 'amount' => $amount, 'currency_code' => $currency, 'expense_date' => '2026-12-01', 'status' => $status, 'created_at' => now(), 'updated_at' => now()]);
        }

        // Seeing the expenses needs its own permission.
        $this->getJson($this->url('expenses'))->assertForbidden();
        $this->signIn(['view projects', 'view construction expenses']);
        $data = $this->getJson($this->url('expenses'))->assertOk()->json('data');

        $this->assertSame(['Fuel', 'Food'], array_column($data['categories'], 'name'));
        $this->assertEquals([150.5, 30], array_column($data['categories'], 'subtotal'));
        $this->assertSame([2, 2], array_column($data['categories'], 'count'));
        $this->assertEquals(50.5, $data['categories'][0]['pending_amount']);
        $this->assertEquals(180.5, $data['total']);
        $this->assertEquals(50.5, $data['pending_amount']);
        $this->assertSame(1, $data['other_currency_count']);
        $this->assertNotContains('rejected', array_column(array_merge(...array_column($data['categories'], 'expenses')), 'status'));
    }

    public function test_the_other_expenses_section_lists_and_adds_plain_expenses(): void
    {
        $this->signIn(['view projects', 'view construction expenses', 'create construction expenses']);
        $other = $this->sections()[2];
        $this->assertSame([], $other['items']);
        $type = DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'name' => 'Government', 'code' => 'GOV', 'created_at' => now(), 'updated_at' => now()]);
        $expenses = '/api/v1/construction/construction-expenses';

        $this->postJson($expenses, ['project_id' => $this->project->id, 'project_section_id' => $other['id'], 'expense_category_id' => $type, 'description' => 'Building permit', 'amount' => 250, 'expense_date' => '2026-12-20'])
            ->assertCreated()->assertJsonPath('data.status', 'pending');
        $this->postJson($expenses, ['project_id' => $this->project->id, 'expense_category_id' => $type, 'description' => 'No section', 'amount' => 10, 'expense_date' => '2026-12-20'])->assertCreated();

        // The section shows only its own expenses, and counts them as awaiting approval.
        $listed = $this->getJson("{$expenses}?project_id={$this->project->id}&project_section_id={$other['id']}")->assertOk()->json('data');
        $this->assertSame(['Building permit'], array_column($listed, 'description'));
        $this->assertEquals(250, $this->sections()[2]['pending_amount']);
    }

    private function url(string $path): string
    {
        return "/api/v1/construction/projects/{$this->project->id}/{$path}";
    }

    private function sections(): array
    {
        return $this->getJson($this->url('breakdown'))->assertOk()->json('data.sections');
    }

    private function makeProject(Company $company, string $name, float $amount): Project
    {
        return Project::create(['company_id' => $company->id, 'reference' => "PRJ-{$name}", 'name' => $name, 'contract_amount' => $amount, 'currency_code' => 'USD']);
    }

    private function signIn(array $permissions, ?Company $company = null): void
    {
        $user = User::factory()->create(['status' => 'active', 'user_type' => 'admin']);
        $user->forceFill(['company_id' => ($company ?? $this->company)->id])->save();
        $user->givePermissionTo(array_map(fn ($name) => Permission::findOrCreate($name, 'web'), $permissions));
        Sanctum::actingAs($user);
    }
}

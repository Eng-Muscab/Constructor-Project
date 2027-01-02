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
        $this->signIn(['view projects', 'edit projects', 'create construction expenses', 'edit construction expenses', 'manage extra money']);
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

    public function test_structural_can_be_divided_inside_its_own_percentage_and_joined_again(): void
    {
        $this->project->forceFill(['floors' => 2])->save();
        $structural = $this->sections()[0];
        $floor = $structural['items'][0]['children'][0]['id'];
        $this->postJson($this->url('items'), $this->worker($floor, 100, 200))->assertCreated();
        $divide = fn (array $data) => $this->putJson($this->url('structure'), $data);

        $divide(['divided' => true])->assertUnprocessable();
        $divide(['divided' => true, 'sub_percent' => 40])->assertStatus(422);
        // $20,000 is already used, so Super-structure cannot get less than that.
        $divide(['divided' => true, 'sub_percent' => 25])->assertStatus(409);
        $this->assertSame(['structural', 'finishing', 'other'], array_column($this->sections(), 'code'));

        [$sub, $super, $finishing, $other] = $divide(['divided' => true, 'sub_percent' => 15])->assertOk()->json('data.sections');
        $this->assertSame(['sub_structure', 'super_structure', 'finishing', 'other'], array_column([$sub, $super, $finishing, $other], 'code'));
        $this->assertEquals([15000, 25000, 60000], array_column([$sub, $super, $finishing], 'allocated_amount'));
        $this->assertSame(['Structural', 'Structural', null], array_column([$sub, $super, $finishing], 'part_of'));
        // What was entered stays, in Super-structure, and each has its own limit.
        $this->assertSame($structural['id'], $super['id']);
        $this->assertEquals([0, 20000], [$sub['used_amount'], $super['used_amount']]);
        $this->assertSame(['Faryamo', 'Feyrole', 'Material', 'Rentals'], array_column($sub['items'], 'name'));
        $this->assertSame(['Foundation'], array_column($sub['items'][0]['children'], 'name'));
        $this->assertSame(['1st Floor', '2nd Floor'], array_column($super['items'][0]['children'], 'name'));
        $divide(['divided' => true, 'sub_percent' => 10])->assertStatus(409);
        $line = $this->postJson($this->url('items'), $this->worker($sub['items'][0]['children'][0]['id'], 100, 150))->assertCreated()->json('data.id');
        $this->postJson($this->url('items'), $this->worker($sub['items'][0]['children'][0]['id'], 1, 1))->assertStatus(422);

        // Every cost stays in one section and the total is right.
        Permission::findOrCreate('view construction expenses', 'web');
        auth()->user()->givePermissionTo('view construction expenses');
        $expenses = $this->getJson($this->url('expenses'))->assertOk()->json('data');
        $this->assertEquals(35000, $expenses['total']);
        $this->assertSame(['Sub-structure', 'Super-structure', 'Finishing', 'Other Expenses'], array_column($expenses['sections'], 'name'));
        $this->assertEqualsCanonicalizing(['Sub-structure', 'Super-structure'], array_column($expenses['categories'][0]['expenses'], 'section'));

        // It is joined only while Sub-structure is empty.
        $divide(['divided' => false])->assertStatus(409);
        DB::table('project_items')->where('id', $line)->delete();
        $joined = $divide(['divided' => false])->assertOk()->json('data.sections');
        $this->assertSame(['structural', 'finishing', 'other'], array_column($joined, 'code'));
        $this->assertEquals([40, 20000], [$joined[0]['budget_percent'], $joined[0]['used_amount']]);
        $divide(['divided' => false])->assertStatus(409);

        $this->signIn(['view projects', 'edit projects']);
        $divide(['divided' => true, 'sub_percent' => 15])->assertForbidden();
    }

    public function test_sections_start_with_their_parts_and_floors_follow_the_project(): void
    {
        $names = fn (array $items) => array_column($items, 'name');
        [$structural, $finishing, $other] = $this->sections();
        $this->assertSame(['Faryamo', 'Feyrole', 'Material', 'Rentals'], $names($structural['items']));
        $this->assertSame(['Tubiste', 'Korontiste', 'Fuundi B', 'Fuundi S', 'Batuuto', 'Mutuleeliste', 'Rinjiile', 'Material', 'Rentals'], $names($finishing['items']));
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
        $this->assertSame(['Tubiste', 'Korontiste', 'Fuundi B', 'Fuundi S', 'Batuuto', 'Mutuleeliste', 'Rinjiile', 'Painting', 'Material', 'Rentals'], $names($this->sections()[1]['items']));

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

        // A floor nobody was given to cannot be done, also when it was marked before.
        $first = $faryamo['children'][0]['id'];
        $this->patchJson($item . $first, ['progress' => 100])->assertUnprocessable()->assertJsonPath('message', 'Assign an engineer to this floor first.');
        DB::table('project_items')->where('id', $first)->update(['progress' => 100]);
        $this->assertSame(0, $this->sections()[0]['items'][0]['progress']);
        $assign = fn (array $floor) => $this->postJson($this->url('items'), $this->worker($floor['id'], 1, 1))->assertCreated()->json('data.id');
        $line = $assign($faryamo['children'][0]);
        $this->assertSame(0, $this->sections()[0]['items'][0]['children'][0]['progress']);
        $set($faryamo['children'][0], 100);
        $assign($faryamo['children'][0]);
        $this->assertSame(100, $this->sections()[0]['items'][0]['children'][0]['progress']);
        // Moved to another floor, it starts there.
        DB::table('project_items')->where('id', $faryamo['children'][1]['id'])->update(['progress' => 70]);
        $this->patchJson($item . $line, ['parent_id' => $faryamo['children'][1]['id']])->assertOk();
        $this->assertSame([100, 0, 0], array_column($this->sections()[0]['items'][0]['children'], 'progress'));

        $assign($faryamo['children'][2]);
        $assign($feyrole['children'][0]);
        foreach ($faryamo['children'] as $floor) {
            $set($floor, 100);
        }
        $set($feyrole['children'][0], 50);
        $this->assertNull($material['progress']);

        $data = $this->getJson($this->url('breakdown'))->json('data');
        $this->assertSame([100, 16, null, null], array_column($data['sections'][0]['items'], 'progress'));
        $this->assertSame(58, $data['sections'][0]['progress']); // (100 + 16.67) / 2
        $this->assertSame(0, $data['sections'][1]['progress']); // its trades have no work done yet
        $this->assertSame(23, $data['progress']); // 40% of the budget x 58.33%; finishing has not started

        // Work inside a floor replaces the floor's own percent, and a floor with an engineer is never removed.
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
        foreach ([['unpaid', 'USD', 1000], ['paid', 'USD', 500], ['rejected', 'USD', 9000], ['unpaid', 'EUR', 40]] as $index => [$status, $currency, $amount]) {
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
        $this->assertEquals([4000, 96000, 1520, 98480, 2480, 1], [$finance['received_amount'], $finance['to_receive_amount'], $finance['spent_amount'], $finance['left_of_contract'], $finance['profit_amount'], $finance['other_currency_count']]);
        $this->assertSame(['Expenses', 'Wages'], array_column($finance['costs'], 'label'));

        // The profit report lists every project with the same figures, plus what belongs to no project.
        $report = '/api/v1/construction/reports/projects';
        $this->getJson($report)->assertForbidden();
        $this->signIn(['view reports', 'view revenues', 'view construction expenses']);
        $this->getJson($report)->assertForbidden();
        $row('construction_expenses', ['company_id' => $company, 'expense_category_id' => $category, 'expense_no' => 'OFFICE', 'description' => 'Rent', 'amount' => 300, 'currency_code' => 'USD', 'expense_date' => '2026-12-01', 'status' => 'unpaid']);
        $money = ['view reports', 'view revenues', 'view construction expenses', 'view payroll periods'];
        $this->signIn($money);
        $data = $this->getJson($report)->assertOk()->assertJsonCount(2, 'data.projects')->json('data');
        $line = collect($data['projects'])->firstWhere('id', $this->project->id);
        foreach (['contract_amount', 'received_amount', 'spent_amount', 'profit_amount'] as $figure) {
            $this->assertEquals($finance[$figure], $line[$figure]);
        }
        $this->assertTrue($line['other_currency']);
        $this->assertEquals([['USD', 300, -300]], array_map(fn ($cost) => [$cost['currency_code'], $cost['expenses'], $cost['profit_amount']], $data['company_costs']));

        $other = Company::create(['name' => 'Other', 'code' => 'OTHER-SUM']);
        $this->signIn($money, $other);
        $this->getJson($report)->assertOk()->assertJsonCount(0, 'data.projects')->assertJsonCount(0, 'data.company_costs');
        $this->signIn(['view projects'], $other);
        $this->getJson($this->url('summary'))->assertNotFound();
    }

    public function test_the_material_part_lists_every_material_and_holds_each_one_once(): void
    {
        $add = fn (string $name, array $values = []) => DB::table('materials')->insertGetId($values + ['company_id' => $this->company->id, 'code' => $name, 'name' => $name, 'unit' => 'bag']);
        $steel = $add('Bir');
        $add('Alwaax');
        $add('Old', ['is_active' => false]);
        $add('Foreign', ['company_id' => Company::create(['name' => 'Else', 'code' => 'ELSE'])->id]);

        $this->signIn(['view projects']);
        $this->assertSame([], $this->getJson($this->url('breakdown'))->json('data.materials'));
        $this->signIn(['view projects', 'edit projects']);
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

    public function test_expenses_count_when_registered_and_sections_must_match_the_project(): void
    {
        $structuralId = $this->sections()[0]['id'];
        $categoryId = DB::table('expense_categories')->insertGetId([
            'company_id' => $this->company->id, 'name' => 'Site', 'code' => 'SITE', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $expense = fn (string $no, array $extra = []) => $this->postJson('/api/v1/construction/construction-expenses', $extra + [
            'project_id' => $this->project->id, 'project_section_id' => $structuralId, 'expense_category_id' => $categoryId,
            'expense_no' => $no, 'description' => 'Test', 'amount' => 250, 'currency_code' => 'USD', 'expense_date' => '2026-12-01',
        ]);

        // Nobody approves an expense.
        $id = $expense('E-1')->assertCreated()->assertJsonPath('data.status', 'unpaid')->json('data.id');
        $this->postJson("/api/v1/construction/construction-expenses/{$id}/decision", ['decision' => 'approved'])->assertNotFound();
        $expense('E-2')->assertCreated();
        $expense('E-3', ['currency_code' => 'EUR'])->assertCreated();
        $expense('E-4', ['project_section_id' => null])->assertCreated();

        $this->getJson($this->url('breakdown'))->assertOk()
            ->assertJsonPath('data.sections.0.spent_amount', 500)
            ->assertJsonPath('data.unassigned_expenses.spent_amount', 250)
            ->assertJsonPath('data.other_currency_expense_count', 1);

        $expense('E-6', ['currency_code' => null])->assertCreated()->assertJsonPath('data.currency_code', 'USD');

        $second = $this->makeProject($this->company, 'Second', 10);
        $expense('E-5', ['project_id' => $second->id])->assertStatus(422);
        $unpaidId = DB::table('construction_expenses')->where('expense_no', 'EXPCH0002')->value('id');
        $this->patchJson("/api/v1/construction/construction-expenses/{$unpaidId}", ['project_id' => $second->id, 'expense_category_id' => $categoryId])
            ->assertOk()->assertJsonPath('data.project_section_id', null);
    }

    public function test_paid_expenses_are_locked_and_deleted_ones_are_not_counted(): void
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

        foreach (['partially_paid', 'paid'] as $status) {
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
        $line = ['type' => 'labour', 'parent_id' => $faryamo['children'][0]['id'], 'engineer_id' => $this->engineer('Cali', 'Usta'), 'quantity' => 120, 'unit_price' => 2.5];

        $this->postJson($this->url('items'), ['type' => 'labour'])->assertUnprocessable()
            ->assertJsonValidationErrors(['parent_id', 'engineer_id', 'quantity', 'unit_price']);
        // Only a Faryamo or Feyrole floor takes worker lines; not the part itself or the Material part.
        $this->postJson($this->url('items'), ['parent_id' => $faryamo['id']] + $line)->assertUnprocessable();
        $this->postJson($this->url('items'), ['parent_id' => $material['id']] + $line)->assertUnprocessable();

        $created = $this->postJson($this->url('items'), $line)->assertCreated()->json('data');
        $this->assertSame(['Cali Usta', 'm²', '300.00'], [$created['name'], $created['unit'], $created['planned_amount']]);
        $this->postJson($this->url('items'), ['parent_id' => $faryamo['children'][1]['id'], 'engineer_id' => $this->engineer('Xasan', ''), 'quantity' => 10, 'unit_price' => 3] + $line)->assertCreated();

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
            ->assertJsonPath('data.planned_amount', '250.00')->assertJsonPath('data.payment_status', 'unpaid');
        $this->patchJson($item . $created['id'], ['parent_id' => $feyrole['children'][0]['id']])->assertUnprocessable();
        $this->patchJson($item . $created['id'], ['parent_id' => $faryamo['children'][1]['id']])->assertOk();
        $this->assertCount(2, $this->sections()[0]['items'][0]['children'][1]['children']);

        $this->deleteJson($item . $created['id'], ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->assertEquals(30, $this->sections()[0]['items'][0]['planned_total']);

        // Another company cannot add to this project's floors.
        $this->signIn(['view projects', 'edit projects'], Company::create(['name' => 'Other', 'code' => 'BRK-OTHER']));
        $this->postJson($this->url('items'), $line)->assertNotFound();
    }

    private function material(string $name, ?string $category = null): int
    {
        $company = ['company_id' => $this->company->id];
        $categoryId = $category ? DB::table('material_categories')->insertGetId($company + ['code' => $category, 'name' => $category]) : null;

        return DB::table('materials')->where($company + ['name' => $name])->value('id')
            ?? DB::table('materials')->insertGetId($company + ['code' => $name, 'name' => $name, 'unit' => 'bag', 'material_category_id' => $categoryId]);
    }

    public function test_materials_are_entered_from_invoices_with_many_rows_and_an_uploaded_file(): void
    {
        [$structural, $finishing, $other] = $this->sections();
        $this->assertSame('Other Expenses', $other['name']);
        $material = $structural['items'][2];
        $invoices = $this->url('material-invoices');
        $item = '/api/v1/construction/project-items/';
        $rows = [['material_id' => $cement = $this->material('Cement', 'Concrete'), 'quantity' => 10, 'unit_price' => 8.5], ['material_id' => $steel = $this->material('Bir 16 mm'), 'quantity' => 2, 'unit_price' => 100]];

        $this->postJson($invoices, ['parent_id' => $material['id']])->assertUnprocessable()->assertJsonValidationErrors(['invoice_no', 'rows']);
        // An item must be in the materials list: no typed name, no inactive one, none of another company.
        $inactive = $this->material('Old');
        DB::table('materials')->where('id', $inactive)->update(['is_active' => false]);
        $foreign = DB::table('materials')->insertGetId(['company_id' => Company::create(['name' => 'Else', 'code' => 'BRK-MAT'])->id, 'code' => 'F', 'name' => 'Foreign', 'unit' => 'bag']);
        foreach ([['name' => 'Typed'], ['material_id' => $inactive], ['material_id' => $foreign]] as $wrong) {
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-1', 'rows' => [$wrong + ['quantity' => 1, 'unit_price' => 1]]])
                ->assertUnprocessable()->assertJsonValidationErrors(['rows.0.material_id']);
        }
        // Only a Material part takes invoices.
        $this->postJson($invoices, ['parent_id' => $structural['items'][0]['id'], 'invoice_no' => 'INV-1', 'rows' => $rows])->assertUnprocessable();

        $charges = function (array $part) {
            $invoice = collect($part['invoices'])->firstWhere('invoice_no', 'INV-3');

            return [$invoice['discount'], $invoice['tax'], $invoice['total'], $invoice['payment_status']];
        };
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

            // A material on an invoice stays, but can be made inactive; its rows can still be edited.
            $this->signIn(['view projects', 'edit projects', 'edit materials', 'delete materials']);
            $this->deleteJson("/api/v1/construction/materials/{$cement}", ['reason' => 'Entered twice by mistake'])->assertConflict();
            $this->patchJson("/api/v1/construction/materials/{$cement}", ['is_active' => false])->assertOk();
            $this->patchJson($item . $more[0]['id'], ['material_id' => $cement, 'quantity' => 10])->assertOk();
            $this->patchJson("/api/v1/construction/materials/{$cement}", ['is_active' => true])->assertOk();

            // Editing a row recalculates its total.
            $this->patchJson($item . $created[0]['id'], ['quantity' => 4, 'invoice_no' => 'INV-2', 'material_id' => $steel])->assertOk()
                ->assertJsonPath('data.planned_amount', '34.00')->assertJsonPath('data.invoice_no', 'INV-2')->assertJsonPath('data.name', 'Bir 16 mm')->assertJsonPath('data.category', null)->assertJsonPath('data.unit', 'bag');
            $this->assertEquals(319, $this->sections()[0]['items'][2]['planned_total']);

            // An invoice has a discount and a tax: the part costs its rows − discount + tax.
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-3', 'rows' => [$rows[1]], 'discount' => 201])
                ->assertUnprocessable()->assertJsonValidationErrors(['discount']);
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-3', 'rows' => [$rows[1]], 'discount' => 20, 'tax' => 9.5, 'invoice_date' => '2026-12-20 09:30'])->assertCreated();
            $part = $this->sections()[0]['items'][2];
            $this->assertEquals(319 + 200 - 20 + 9.5, $part['planned_total']);
            $this->assertEquals([20, 9.5, 189.5, 'unpaid'], $charges($part));
            // More rows of it keep its discount and tax; editing a row can change them for the whole invoice.
            $this->postJson($invoices, ['parent_id' => $material['id'], 'invoice_no' => 'INV-3', 'rows' => [$rows[0]]])->assertCreated();
            $inv3 = collect($this->sections()[0]['items'][2]['children'])->firstWhere('invoice_no', 'INV-3');
            $date = fn () => DB::table('project_material_invoices')->where('invoice_no', 'INV-3')->value('invoice_date');
            $this->patchJson($item . $inv3['id'], ['discount' => 5, 'tax' => 0])->assertOk();
            $this->assertSame('2026-12-20', $date());
            $this->patchJson($item . $inv3['id'], ['invoice_date' => 'soon'])->assertUnprocessable()->assertJsonValidationErrors(['invoice_date']);
            $this->patchJson($item . $inv3['id'], ['invoice_date' => '2026-12-21 14:05'])->assertOk();
            $this->assertSame('2026-12-21', $date());
            $part = $this->sections()[0]['items'][2];
            $this->assertEquals([5, 0, 280, 'unpaid'], $charges($part));
            $this->assertSame('2026-12-21', collect($part['invoices'])->firstWhere('invoice_no', 'INV-3')['invoice_date']);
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
            [$fuel, 100, 'USD', 'unpaid', $this->project->id], [$fuel, 50.5, 'USD', 'partially_paid', $this->project->id],
            [$food, 30, 'USD', 'paid', $this->project->id], [$food, 999, 'USD', 'rejected', $this->project->id],
            [$food, 70, 'EUR', 'unpaid', $this->project->id], [$fuel, 500, 'USD', 'unpaid', $other->id],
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
        $this->assertEquals(180.5, $data['total']);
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

        // Registered is paid, so it needs to say how, and the payment is saved with it.
        $permit = ['project_id' => $this->project->id, 'project_section_id' => $other['id'], 'expense_category_id' => $type, 'description' => 'Building permit', 'amount' => 250, 'expense_date' => '2026-12-20 08:15'];
        $this->postJson($expenses, $permit)->assertUnprocessable()->assertJsonValidationErrors(['payment_method_id']);
        $this->assertSame(0, DB::table('construction_expenses')->count());
        $id = $this->postJson($expenses, $permit + ['payment_method_id' => $this->method()])->assertCreated()->assertJsonPath('data.status', 'paid')->assertJsonPath('data.balance', 0)->json('data.id');
        $payment = fn () => DB::table('payments')->first();
        $this->assertEquals([250, '2026-12-20 08:15:00', 'posted'], [$payment()->amount, $payment()->payment_date, $payment()->status]);
        $this->postJson($expenses, ['project_id' => $this->project->id, 'expense_category_id' => $type, 'description' => 'No section', 'amount' => 10, 'expense_date' => '2026-12-20'])->assertCreated();

        // The section shows only its own expenses, and counts them as spent.
        $listed = $this->getJson("{$expenses}?project_id={$this->project->id}&project_section_id={$other['id']}")->assertOk()->json('data');
        $this->assertSame(['Building permit'], array_column($listed, 'description'));
        $this->assertEquals(250, $this->sections()[2]['spent_amount']);

        // It is always paid: its payment is not cancelled on its own, and an unpaid expense cannot be moved here.
        $this->signIn(['manage cancelled payments', 'edit construction expenses', 'view transactions']);
        $why = ['reason' => 'Entered with the wrong amount'];
        $this->deleteJson("/api/v1/construction/payments/{$payment()->id}", $why)->assertStatus(409);
        $this->assertNull($this->getJson('/api/v1/construction/transactions')->assertOk()->json('data.0.payment_id'));
        $unpaid = DB::table('construction_expenses')->where('description', 'No section')->value('id');
        $this->patchJson("{$expenses}/{$unpaid}", ['project_section_id' => $other['id']])->assertStatus(409);
        $this->assertSame(['posted', 'paid', null], [$payment()->status, DB::table('construction_expenses')->where('id', $id)->value('status'), DB::table('construction_expenses')->where('id', $unpaid)->value('project_section_id')]);

        // The amount is locked, the date moves with its payment, and deleting it cancels the payment.
        $this->signIn(['edit construction expenses', 'delete construction expenses']);
        $this->patchJson("{$expenses}/{$id}", ['amount' => 300])->assertStatus(409);
        $this->patchJson("{$expenses}/{$id}", ['expense_date' => '2026-12-21 10:00'])->assertOk();
        $this->assertSame('2026-12-21 10:00:00', $payment()->payment_date);
        $reason = ['reason' => 'Entered with the wrong amount'];
        $this->deleteJson("{$expenses}/{$id}", $reason)->assertForbidden();
        $this->assertSame('posted', $payment()->status);
        $this->signIn(['delete construction expenses', 'manage cancelled payments']);
        $this->deleteJson("{$expenses}/{$id}", $reason)->assertNoContent();
        $this->assertSame(['cancelled', 0], [$payment()->status, DB::table('construction_expenses')->where('id', $id)->count()]);
    }

    public function test_the_expenses_tab_shows_everything_the_project_costs(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        [$formwork, , $material, $rentals] = $this->sections()[0]['items'];
        $this->postJson($this->url('items'), $this->worker($formwork['children'][0]['id'], 100, 2.5))->assertCreated();
        $this->postJson($this->url('items'), ['type' => 'rental', 'parent_id' => $rentals['id'], 'name' => 'Mixer', 'days' => 4, 'price_per_day' => 10, 'start_date' => '2026-12-28'])->assertCreated();
        $this->postJson($this->url('material-invoices'), ['parent_id' => $material['id'], 'invoice_no' => 'INV-1', 'invoice_date' => '2026-12-27', 'tax' => 5, 'rows' => [['material_id' => $this->material('Cement'), 'quantity' => 10, 'unit_price' => 8]]])->assertCreated();
        $employee = DB::table('employees')->insertGetId(['company_id' => $this->company->id, 'employee_no' => 'EMP1', 'first_name' => 'Asha', 'last_name' => 'Nur', 'hire_date' => '2026-01-01']);
        foreach (['2026-12-01', '2026-12-02'] as $date) {
            $day = DB::table('attendance')->insertGetId(['company_id' => $this->company->id, 'project_id' => $this->project->id, 'attendance_date' => $date]);
            DB::table('attendance_details')->insert(['attendance_id' => $day, 'employee_id' => $employee, 'status' => 'present', 'amount' => 20]);
        }

        // Salaries are only for people who may see them.
        $this->signIn(['view projects', 'view construction expenses']);
        $data = $this->getJson($this->url('expenses'))->assertOk()->assertJsonPath('data.salaries_hidden', true)->json('data');
        $this->assertSame(['structural', 'finishing', 'other'], array_column($data['sections'], 'code'));
        $this->assertSame(['Workers', 'Materials', 'Rentals'], array_column($data['categories'], 'name'));
        $this->assertEquals([[250, 85, 40], 375], [array_column($data['categories'], 'subtotal'), $data['total']]);
        [$worker, $invoice, $rental] = array_map(fn ($group) => $group['expenses'][0], $data['categories']);
        $this->assertSame(['Faryamo · 1st Floor · 100 m² × 2.5', 'Structural', 'unpaid'], [$worker['description'], $worker['section'], $worker['status']]);
        $this->assertSame(['INV-1', 'Cement', '2026-12-27'], [$invoice['expense_no'], $invoice['description'], $invoice['expense_date']]);
        $this->assertSame(['Mixer · 4 days × 10', '2026-12-28'], [$rental['description'], $rental['expense_date']]);

        $this->signIn(['view projects', 'view construction expenses', 'view payroll periods']);
        $data = $this->getJson($this->url('expenses'))->assertOk()->json('data');
        $this->assertEquals(['Wages', 40, 415], [$data['categories'][3]['name'], $data['categories'][3]['subtotal'], $data['total']]);
        $this->assertSame(['Asha Nur', '2 days worked'], [$data['categories'][3]['expenses'][0]['paid_to'], $data['categories'][3]['expenses'][0]['description']]);
    }

    private function method(): int
    {
        return DB::table('payment_methods')->where('company_id', $this->company->id)->value('id')
            ?? DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-O', 'name' => 'Waafi', 'method_type' => 'mobile', 'is_active' => true]);
    }

    public function test_floors_and_money_added_later_raise_the_contract_and_every_limit(): void
    {
        $add = fn (array $data) => $this->postJson($this->url('contract-additions'), $data + ['addition_date' => '2026-12-27']);
        $add(['floors_added' => 3])->assertUnprocessable()->assertJsonValidationErrors(['amount']);
        // Without a number of floors there is nothing to add to.
        $add(['floors_added' => 3, 'amount' => 30000])->assertStatus(422);
        $this->assertSame(0, DB::table('project_contract_additions')->count());

        $this->project->forceFill(['floors' => 5])->save();
        $data = $add(['floors_added' => 3, 'amount' => 30000, 'notes' => 'Three more floors'])->assertCreated()->json('data');
        $this->assertEquals([130000, 8, 100000, 5], [$data['contract_amount'], $data['floors'], $data['first_contract_amount'], $data['first_floors']]);
        $this->assertEquals([52000, 78000], array_column(array_slice($data['sections'], 0, 2), 'limit_amount'));
        $this->assertCount(8, $data['sections'][0]['items'][0]['children']);
        $this->assertCount(8, $data['sections'][1]['items'][0]['children']);
        $this->assertSame('8th Floor', $data['sections'][0]['items'][0]['children'][7]['name']);
        $this->assertDatabaseHas('projects', ['id' => $this->project->id, 'floors' => 8, 'contract_amount' => 130000]);

        // The project form holds the totals, so it cannot go below what was added.
        $project = "/api/v1/construction/projects/{$this->project->id}";
        $this->patchJson($project, ['contract_amount' => 20000])->assertStatus(422);
        $this->patchJson($project, ['floors' => 3])->assertStatus(422);
        $this->patchJson($project, ['contract_amount' => 140000])->assertOk();

        // An addition goes away again only while nothing was entered on its floors and its money is not used.
        $addition = '/api/v1/construction/project-contract-additions/' . $data['contract_additions'][0]['id'];
        $reason = ['reason' => 'The customer changed their mind'];
        $line = $this->worker($data['sections'][0]['items'][0]['children'][7]['id'], 1, 10);
        $id = $this->postJson($this->url('items'), $line)->assertCreated()->json('data.id');
        $this->deleteJson($addition, $reason)->assertStatus(409);
        $this->deleteJson("/api/v1/construction/project-items/{$id}", $reason)->assertNoContent();
        $this->postJson($this->url('items'), $this->worker($data['sections'][0]['items'][0]['children'][0]['id'], 1, 50000))->assertCreated();
        $this->deleteJson($addition, $reason)->assertStatus(409);
        $this->assertDatabaseHas('projects', ['id' => $this->project->id, 'floors' => 8, 'contract_amount' => 140000]);
        DB::table('project_items')->where('type', 'labour')->delete();
        $this->deleteJson($addition, $reason)->assertNoContent();
        $this->assertDatabaseHas('projects', ['id' => $this->project->id, 'floors' => 5, 'contract_amount' => 110000]);
        $this->assertCount(5, $this->sections()[0]['items'][0]['children']);

        $this->signIn(['view projects']);
        $add(['amount' => 5])->assertForbidden();
        $this->signIn(['edit projects'], Company::create(['name' => 'Other', 'code' => 'BRK-ADD']));
        $add(['amount' => 5])->assertNotFound();
    }

    public function test_a_section_cannot_use_more_than_its_limit_until_extra_money_is_approved(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        [$structural, $finishing, $other] = $this->sections();
        $floor = $structural['items'][0]['children'][0]['id'];
        $material = $structural['items'][2]['id'];
        $category = DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'name' => 'Transport', 'code' => 'TRN', 'created_at' => now(), 'updated_at' => now()]);
        $expense = fn (array $section, float $amount) => ['project_id' => $this->project->id, 'project_section_id' => $section['id'], 'expense_category_id' => $category, 'description' => 'Truck', 'amount' => $amount, 'expense_date' => '2026-12-20'];
        $expenses = '/api/v1/construction/construction-expenses';
        $invoice = fn (float $price, array $more = []) => $this->postJson($this->url('material-invoices'), $more + ['parent_id' => $material, 'invoice_no' => 'INV-1', 'rows' => [['material_id' => $this->material('Cement'), 'quantity' => 1, 'unit_price' => $price]]]);

        // $40,000: workers 20,000, invoice 15,000 - 1,000 + 500, and an expense 3,000.
        $lineId = $this->postJson($this->url('items'), $this->worker($floor, 100, 200))->assertCreated()->json('data.id');
        $invoice(15000, ['discount' => 1000, 'tax' => 500])->assertCreated();
        $expenseId = $this->postJson($expenses, $expense($structural, 3000))->assertCreated()->json('data.id');
        $section = $this->sections()[0];
        $this->assertEquals([40000, 0, 37500, 2500], [$section['limit_amount'], $section['extra_amount'], $section['used_amount'], $section['left_amount']]);

        // Every way of adding a cost is refused, and says how much is left.
        $rows = DB::table('project_items')->count();
        $message = 'Structural has only $2,500 left of its $40,000. This adds $5,000, which is $2,500 too much. An admin must approve extra money first.';
        $this->postJson($this->url('items'), $this->worker($floor, 100, 50))->assertStatus(422)->assertJsonPath('message', $message);
        $invoice(5000)->assertStatus(422);
        $this->postJson($expenses, $expense($structural, 5000))->assertStatus(422)->assertJsonPath('message', $message);
        $this->patchJson("/api/v1/construction/project-items/{$lineId}", ['quantity' => 125])->assertStatus(422);
        $this->patchJson("{$expenses}/{$expenseId}", ['expense_category_id' => $category, 'amount' => 8000])->assertStatus(422)->assertJsonPath('message', $message);
        $this->assertSame([$rows, 1], [DB::table('project_items')->count(), DB::table('construction_expenses')->count()]);
        // Exactly what is left is allowed; then it is full. Changes that cost nothing still work.
        $this->patchJson("{$expenses}/{$expenseId}", ['expense_category_id' => $category, 'amount' => 5500])->assertOk();
        $this->postJson($this->url('items'), $this->worker($floor, 1, 1))->assertStatus(422)
            ->assertJsonPath('message', 'Structural has used all of its $40,000, so $1 more cannot be added. An admin must approve extra money first.');
        $this->patchJson("/api/v1/construction/project-items/{$floor}", ['progress' => 60])->assertOk();

        // Finishing has its own limit; Other Expenses has none.
        $this->postJson($expenses, $expense($finishing, 60001))->assertStatus(422);
        $this->postJson($expenses, $expense($other, 500000) + ['payment_method_id' => $this->method()])->assertCreated();
        $this->assertNull($this->sections()[2]['limit_amount']);

        // Extra money approved by someone who may opens it up, and is listed with who and why.
        $extra = ['project_section_id' => $structural['id'], 'amount' => 6000, 'reason' => 'Steel became more expensive'];
        $this->postJson($this->url('budget-extras'), ['reason' => ''] + $extra)->assertUnprocessable()->assertJsonValidationErrors(['reason']);
        $this->postJson($this->url('budget-extras'), ['project_section_id' => $other['id']] + $extra)->assertStatus(422);
        $extraId = $this->postJson($this->url('budget-extras'), $extra)->assertCreated()->json('data.sections.0.extras.0.id');
        $section = $this->sections()[0];
        $this->assertEquals([40000, 6000, 46000, 6000], [$section['allocated_amount'], $section['extra_amount'], $section['limit_amount'], $section['left_amount']]);
        $this->assertSame([auth()->user()->name, 'Steel became more expensive'], [$section['extras'][0]['approved_by'], $section['extras'][0]['reason']]);
        $this->postJson($this->url('items'), $this->worker($floor, 100, 50))->assertCreated();

        // Used extra money cannot be taken back.
        $reason = ['reason' => 'Approved by mistake, sorry'];
        $this->deleteJson("/api/v1/construction/project-budget-extras/{$extraId}", $reason)->assertStatus(409);
        DB::table('project_items')->where('type', 'labour')->delete();
        $this->deleteJson("/api/v1/construction/project-budget-extras/{$extraId}", $reason)->assertNoContent();
        $this->assertEquals(0, $this->sections()[0]['extra_amount']);

        // Editing projects is not enough to approve extra money or to move money between sections.
        $this->signIn(['view projects', 'edit projects']);
        $this->postJson($this->url('budget-extras'), $extra)->assertForbidden();
        $this->putJson($this->url('sections'), ['sections' => []])->assertForbidden();
        $this->signIn(['manage extra money'], Company::create(['name' => 'Other', 'code' => 'BRK-EXT']));
        $this->postJson($this->url('budget-extras'), $extra)->assertNotFound();
    }

    public function test_every_contract_can_have_photos_or_pdfs(): void
    {
        $file = fn (string $name, string $type) => \Illuminate\Http\UploadedFile::fake()->create($name, 20, $type);
        $send = fn (string $path, array $data) => $this->post($this->url($path), $data, ['Accept' => 'application/json']);
        $reason = ['reason' => 'Uploaded to the wrong contract'];
        try {
            $send('contract-files', [])->assertUnprocessable()->assertJsonValidationErrors(['files']);
            $send('contract-files', ['files' => [$file('virus.exe', 'application/x-msdownload')]])->assertUnprocessable();
            $send('contract-files', ['files' => [$file('page 1.jpg', 'image/jpeg'), $file('page 2.pdf', 'application/pdf')]])->assertCreated();
            $data = $send('contract-additions', ['amount' => 500, 'addition_date' => '2026-12-27', 'files' => [$file('more.pdf', 'application/pdf')]])->assertCreated()->json('data');
            $added = $data['contract_additions'][0]['id'];
            $this->assertSame([[null, 'page 1.jpg'], [null, 'page 2.pdf'], [$added, 'more.pdf']], array_map(fn ($row) => [$row['addition_id'], $row['name']], $data['contract_files']));
            $paths = array_map(fn ($row) => public_path(ltrim($row['image_url'], '/')), $data['contract_files']);
            array_map(fn ($path) => $this->assertFileExists($path), $paths);

            // A refused addition leaves no file behind.
            $send('contract-additions', ['floors_added' => 3, 'amount' => 500, 'addition_date' => '2026-12-27', 'files' => [$file('lost.pdf', 'application/pdf')]])->assertStatus(422);
            $this->assertCount(3, \Illuminate\Support\Facades\File::files(dirname($paths[0])));

            // The file goes when it is deleted, or when its contract is.
            $this->deleteJson("/api/v1/construction/project-contract-files/{$data['contract_files'][0]['id']}", $reason)->assertNoContent();
            $this->deleteJson("/api/v1/construction/project-contract-additions/{$added}", $reason)->assertNoContent();
            $this->assertSame([1, 1], [DB::table('project_contract_files')->count(), count(\Illuminate\Support\Facades\File::files(dirname($paths[0])))]);

            $this->signIn(['edit projects', 'view projects'], Company::create(['name' => 'Other', 'code' => 'BRK-FILE']));
            $send('contract-files', ['files' => [$file('x.pdf', 'application/pdf')]])->assertNotFound();
            $this->deleteJson("/api/v1/construction/project-contract-files/{$data['contract_files'][1]['id']}", $reason)->assertNotFound();
        } finally {
            \Illuminate\Support\Facades\File::deleteDirectory(public_path("upload/construction/contracts/{$this->project->id}"));
        }
    }

    public function test_extra_money_can_be_a_percent_of_the_contract(): void
    {
        $extra = ['project_section_id' => $this->sections()[0]['id'], 'reason' => 'Steel became more expensive'];
        $url = $this->url('budget-extras');
        $this->postJson($url, $extra)->assertUnprocessable()->assertJsonValidationErrors(['amount']);
        $this->postJson($url, $extra + ['percent' => 101])->assertUnprocessable();
        $this->postJson($url, $extra + ['percent' => 5, 'amount' => 9])->assertUnprocessable();

        $section = $this->postJson($url, $extra + ['percent' => 5])->assertCreated()->json('data.sections.0');
        $this->assertEquals([5000, 45000, 5, 5000], [$section['extra_amount'], $section['limit_amount'], $section['extras'][0]['percent'], $section['extras'][0]['amount']]);
        // What was approved stays the same when the contract grows.
        $this->postJson($this->url('contract-additions'), ['amount' => 100000, 'addition_date' => '2026-12-27'])->assertCreated();
        $this->assertEquals([5000, 85000], [$this->sections()[0]['extra_amount'], $this->sections()[0]['limit_amount']]);

        $this->project->update(['contract_amount' => 0]);
        DB::table('project_contract_additions')->delete();
        $this->postJson($url, $extra + ['percent' => 5])->assertStatus(422);
        $this->postJson($url, $extra + ['amount' => 5])->assertCreated();
    }

    public function test_amounts_and_phones_refuse_minus_and_zero(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        $floor = $this->sections()[0]['items'][0]['children'][0]['id'];
        foreach ([['unit_price' => 0], ['unit_price' => -5], ['quantity' => 0]] as $wrong) {
            $this->postJson($this->url('items'), $wrong + $this->worker($floor, 1, 1))->assertUnprocessable()->assertJsonValidationErrors(array_keys($wrong));
        }
        $this->signIn(['view projects', 'edit projects', 'create customers']);
        $customer = fn (string $phone) => $this->postJson('/api/v1/construction/customers', ['customer_type' => 'person', 'name' => 'Asha', 'phone' => $phone, 'contact_name' => 'Asha', 'contact_phone' => '0615000000']);
        foreach (['-615000000', '0000', '061-500', 'abc'] as $phone) {
            $customer($phone)->assertUnprocessable()->assertJsonValidationErrors(['phone']);
        }
        foreach (['0615000000', '+252 61 500 0000'] as $phone) {
            $customer($phone)->assertCreated();
        }
        $project = "/api/v1/construction/projects/{$this->project->id}";
        $this->patchJson($project, ['contract_amount' => 0])->assertUnprocessable();
        $this->patchJson($project, ['contract_amount' => -10])->assertUnprocessable();
        $this->patchJson($project, ['contract_amount' => 100])->assertOk();
    }

    public function test_spent_counts_workers_and_material_invoices(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        $items = $this->sections()[0]['items'];
        $this->postJson($this->url('items'), $this->worker($items[0]['children'][0]['id'], 100, 10))->assertCreated();
        $this->postJson($this->url('items'), $this->worker($items[1]['children'][0]['id'], 100, 5))->assertCreated();
        $this->postJson($this->url('material-invoices'), ['parent_id' => $items[2]['id'], 'invoice_no' => 'INV-1', 'rows' => [['material_id' => $this->material('Cement'), 'quantity' => 10, 'unit_price' => 20]], 'discount' => 50, 'tax' => 10])->assertCreated();

        $this->signIn(['view projects', 'view revenues', 'view construction expenses', 'view payroll periods']);
        $finance = $this->getJson($this->url('summary'))->assertOk()->json('data.finance');
        $this->assertEquals([1660, 1500], [$finance['spent_amount'], $finance['workers_not_paid_amount']]);
        $this->assertEquals([['label' => 'Workers', 'amount' => 1500], ['label' => 'Materials', 'amount' => 160]], $finance['costs']);

        // The income statement lists each of these costs and the receipts; its totals are those of the other reports.
        $row = fn (string $table, array $values) => DB::table($table)->insertGetId($values + ['company_id' => $this->company->id, 'created_at' => now(), 'updated_at' => now()]);
        $row('revenues', ['project_id' => $this->project->id, 'revenue_no' => 'REC-0001', 'amount' => 5000, 'currency_code' => 'USD', 'revenue_date' => '2026-12-01 10:00:00']);
        $row('revenues', ['project_id' => $this->project->id, 'revenue_no' => 'REC-0002', 'amount' => 700, 'currency_code' => 'USD', 'revenue_date' => '2026-12-09 10:00:00']);
        $row('construction_expenses', ['project_id' => $this->project->id, 'expense_category_id' => $row('expense_categories', ['name' => 'Office rent', 'code' => 'RENT']), 'expense_no' => 'E1', 'description' => 'Permit', 'amount' => 40, 'currency_code' => 'USD', 'expense_date' => '2026-12-09 12:00:00', 'status' => 'paid']);
        $asha = $row('employees', ['employee_no' => 'EMP1', 'first_name' => 'Asha', 'last_name' => 'Nur', 'hire_date' => '2026-01-01']);
        foreach (['2026-12-08', '2026-12-09'] as $date) {
            DB::table('attendance_details')->insert(['attendance_id' => $row('attendance', ['project_id' => $this->project->id, 'attendance_date' => $date]), 'employee_id' => $asha, 'status' => 'present', 'amount' => 20]);
        }
        $url = '/api/v1/construction/reports/income-statement?';
        $this->getJson($url)->assertForbidden();
        $this->signIn(['view reports', 'view revenues', 'view construction expenses']);
        $this->getJson($url)->assertForbidden();
        $this->signIn(['view reports', 'view revenues', 'view construction expenses', 'view payroll periods']);
        $statement = $this->getJson($url . "project_id={$this->project->id}")->assertOk()->json('data.statement');
        $this->assertEquals([5700, 1740, 3960], [$statement['received_amount'], $statement['spent_amount'], $statement['balance']]);
        // Salaries and expenses without a section are other expenses; an empty section still shows.
        $this->assertEquals([['Structural', 1660, 3], ['Finishing', 0, 0], ['Other Expenses', 80, 2]], array_map(fn ($section) => [$section['name'], $section['amount'], count($section['lines'])], $statement['costs']));
        // The summary names every part, also one that cost nothing, and adds up to its section.
        $this->assertSame(['Faryamo', 'Feyrole', 'Material', 'Rentals'], array_column($statement['costs'][0]['parts'], 'name'));
        $this->assertSame(['Tubiste', 'Korontiste', 'Fuundi B', 'Fuundi S', 'Batuuto', 'Mutuleeliste', 'Rinjiile', 'Material', 'Rentals'], array_column($statement['costs'][1]['parts'], 'name'));
        $this->assertEquals([['name' => 'Permit', 'amount' => 40], ['name' => 'Wages', 'amount' => 40]], $statement['costs'][2]['parts']);
        foreach ($statement['costs'] as $section) {
            $this->assertEquals($section['amount'], array_sum(array_column($section['parts'], 'amount')));
        }
        $this->assertSame([['Other Expenses', 'Permit', null], ['Wages', 'Asha Nur', '2 days worked']], array_map(fn ($line) => [$line['group'], $line['name'], $line['details']], $statement['costs'][2]['lines']));
        DB::table('construction_expenses')->where('expense_no', 'E1')->update(['project_section_id' => DB::table('project_sections')->where('project_id', $this->project->id)->where('code', 'finishing')->value('id')]);
        $this->assertEquals([1660, 40, 40], array_column($this->getJson($url . "project_id={$this->project->id}")->json('data.statement.costs'), 'amount'));
        $this->assertEquals(['contract_amount' => 100000, 'received_amount' => 5700, 'left_amount' => 94300, 'result_amount' => 98260], $statement['contract']);
        $line = collect($this->getJson('/api/v1/construction/reports/projects')->json('data.projects'))->firstWhere('id', $this->project->id);
        $this->assertEquals([$line['received_amount'], $line['spent_amount']], [$statement['received_amount'], $statement['spent_amount']]);

        // One day: only its receipt, its expense and one of the two days worked. The contract stays as it is today.
        $day = $this->getJson($url . "project_id={$this->project->id}&date_from=2026-12-09&date_to=2026-12-09")->assertOk()->json('data.statement');
        $this->assertEquals([['REC-0002'], 700, 60, 640, 94300], [array_column($day['receipts'], 'number'), $day['received_amount'], $day['spent_amount'], $day['balance'], $day['contract']['left_amount']]);
        $this->getJson($url . 'date_from=2026-12-09&date_to=2026-12-08')->assertUnprocessable();
        $this->signIn(['view reports', 'view revenues', 'view construction expenses', 'view payroll periods'], Company::create(['name' => 'Else', 'code' => 'ELSE-IS']));
        $this->getJson($url . "project_id={$this->project->id}")->assertNotFound();
        $this->getJson($url)->assertOk()->assertJsonPath('data.statement', null);
    }

    public function test_engineers_and_material_invoices_are_paid_in_parts(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        $items = $this->sections()[0]['items'];
        $lineId = $this->postJson($this->url('items'), $this->worker($items[0]['children'][0]['id'], 100, 10))->assertCreated()->json('data.id');
        $rows = $this->postJson($this->url('material-invoices'), ['parent_id' => $items[2]['id'], 'invoice_no' => 'INV-1', 'discount' => 50,
            'rows' => [['material_id' => $this->material('Cement'), 'quantity' => 10, 'unit_price' => 20], ['material_id' => $this->material('Sand'), 'quantity' => 1, 'unit_price' => 100]]])->assertCreated()->json('data');
        $invoiceId = DB::table('project_material_invoices')->value('id');
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'name' => 'Waafi', 'code' => 'WAAFI', 'method_type' => 'mobile', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        $item = "/api/v1/construction/project-items/{$lineId}";
        $work = "{$item}/payments";
        $invoice = "/api/v1/construction/project-material-invoices/{$invoiceId}/payments";
        $pay = fn (float $amount) => ['amount' => $amount, 'payment_method_id' => $method, 'payment_date' => '2026-12-27', 'reference' => 'TX-9'];

        // Paying needs its own permission, also for someone who may edit the project.
        $this->postJson($work, $pay(400))->assertForbidden();
        $this->signIn(['view projects', 'edit projects', 'pay construction expenses', 'view transactions', 'view revenues', 'view construction expenses', 'view payroll periods']);
        $this->postJson($work, [])->assertUnprocessable()->assertJsonValidationErrors(['amount', 'payment_method_id', 'payment_date']);
        $this->postJson($work, $pay(-5))->assertUnprocessable();
        $this->postJson($work, $pay(1000.01))->assertStatus(422);
        $this->postJson("/api/v1/construction/project-items/{$items[0]['id']}/payments", $pay(1))->assertNotFound();

        $this->postJson($work, $pay(400))->assertCreated()->assertJsonPath('data.payment_no', 'PAY-0001')->assertJsonPath('data.currency_code', 'USD');
        $line = $this->sections()[0]['items'][0]['children'][0]['children'][0];
        $this->assertEquals(['partially_paid', 400, 'Waafi'], [$line['payment_status'], $line['paid_amount'], $line['payments'][0]['payment_method']]);
        $this->assertEquals(600, $this->getJson($this->url('summary'))->json('data.finance.workers_not_paid_amount'));

        // Paid work keeps its engineer, cannot cost less than was paid, and cannot be deleted. A higher total leaves more to pay.
        $this->patchJson($item, ['quantity' => 39])->assertStatus(409);
        $this->patchJson($item, ['engineer_id' => $this->engineer('Asha', 'Nur')])->assertStatus(409);
        $this->deleteJson($item, ['reason' => 'Entered twice by mistake'])->assertStatus(409);
        $this->patchJson($item, ['quantity' => 40])->assertOk()->assertJsonPath('data.payment_status', 'paid');
        $this->postJson($work, $pay(1))->assertStatus(409);
        $this->patchJson($item, ['quantity' => 100])->assertOk()->assertJsonPath('data.payment_status', 'partially_paid');
        $this->postJson($work, $pay(600))->assertCreated();
        $this->assertSame('paid', $this->sections()[0]['items'][0]['children'][0]['children'][0]['payment_status']);

        // An invoice is paid as a whole: 300 − 50.
        $this->postJson($invoice, $pay(251))->assertStatus(422);
        $this->postJson($invoice, $pay(200))->assertCreated();
        $paid = $this->sections()[0]['items'][2]['invoices'][0];
        $this->assertEquals([250, 200, 'partially_paid'], [$paid['total'], $paid['paid_amount'], $paid['payment_status']]);
        $this->deleteJson("/api/v1/construction/project-items/{$rows[1]['id']}", ['reason' => 'Entered twice by mistake'])->assertStatus(409);
        $this->patchJson("/api/v1/construction/project-items/{$rows[1]['id']}", ['invoice_no' => 'INV-2'])->assertStatus(409);
        $this->patchJson("/api/v1/construction/project-items/{$rows[1]['id']}", ['unit_price' => 50])->assertOk();
        $this->assertSame('paid', $this->sections()[0]['items'][2]['invoices'][0]['payment_status']);

        // All of it is in Transactions, and the costs of the project did not change by paying.
        $list = $this->getJson('/api/v1/construction/transactions?type=engineer')->assertOk()->assertJsonPath('total', 2)->json('data.0');
        $this->assertSame(['Cali — Zope — Faryamo, 1st Floor', 'Waafi'], [$list['details'], $list['payment_method']]);
        $this->getJson('/api/v1/construction/transactions?type=material')->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.details', 'Invoice INV-1 — Zope');
        $this->assertEquals([1200, 0], array_values(array_intersect_key($this->getJson($this->url('summary'))->json('data.finance'), ['spent_amount' => 1, 'workers_not_paid_amount' => 1])));

        // A project with payments stays, and another company cannot pay for it.
        $project = DB::table('projects')->find($this->project->id);
        $this->assertSame(3, \App\Support\DeletedRecords::usedBy('projects', $project->id)['Payments']);
        $this->signIn(['pay construction expenses'], $other = Company::create(['name' => 'Other', 'code' => 'BRK-PAY']));
        $otherMethod = DB::table('payment_methods')->insertGetId(['company_id' => $other->id, 'name' => 'Cash', 'code' => 'CASH', 'method_type' => 'cash', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        $this->postJson($work, ['payment_method_id' => $otherMethod] + $pay(1))->assertNotFound();
        $this->postJson($invoice, ['payment_method_id' => $otherMethod] + $pay(1))->assertNotFound();
    }

    public function test_a_wrong_payment_is_cancelled_with_a_reason_and_owed_again(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        $items = $this->sections()[0]['items'];
        $lineId = $this->postJson($this->url('items'), $this->worker($items[0]['children'][0]['id'], 100, 10))->assertCreated()->json('data.id');
        $this->postJson($this->url('material-invoices'), ['parent_id' => $items[2]['id'], 'invoice_no' => 'INV-1', 'rows' => [['material_id' => $this->material('Cement'), 'quantity' => 1, 'unit_price' => 50]]])->assertCreated();
        $expenseId = DB::table('construction_expenses')->insertGetId(['company_id' => $this->company->id, 'project_id' => $this->project->id, 'expense_no' => 'EXP-1', 'description' => 'Permit',
            'amount' => 80, 'currency_code' => 'USD', 'expense_date' => '2026-12-27', 'status' => 'unpaid', 'created_at' => now(), 'updated_at' => now()]);
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'name' => 'Waafi', 'code' => 'WAAFI', 'method_type' => 'mobile', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        $api = '/api/v1/construction/';
        $pay = fn (string $what, float $amount) => $this->postJson($api . $what . '/payments', ['amount' => $amount, 'payment_method_id' => $method, 'payment_date' => '2026-12-27'])->assertCreated()->json('data.id');
        $expense = fn () => (array) DB::table('construction_expenses')->where('id', $expenseId)->first(['status', 'payment_id']);
        $why = ['reason' => 'Typed the wrong amount today'];

        $can = ['view projects', 'edit projects', 'pay construction expenses', 'view transactions'];
        $this->signIn($can);
        [$first, $second] = [$pay("project-items/{$lineId}", 400), $pay("project-items/{$lineId}", 600)];
        $invoice = $pay('project-material-invoices/' . DB::table('project_material_invoices')->value('id'), 50);
        [$part, $rest] = [$pay("construction-expenses/{$expenseId}", 30), $pay("construction-expenses/{$expenseId}", 50)];
        $this->deleteJson("{$api}payments/{$first}", $why)->assertForbidden();

        $this->signIn([...$can, 'manage cancelled payments']);
        $this->deleteJson("{$api}payments/{$first}", ['reason' => 'wrong'])->assertUnprocessable()->assertJsonValidationErrors(['reason']);
        $this->deleteJson("{$api}payments/{$first}", $why)->assertOk()->assertJsonPath('data.status', 'cancelled')->assertJsonPath('data.cancel_reason', $why['reason']);
        $this->deleteJson("{$api}payments/{$first}", $why)->assertStatus(409);
        $line = $this->sections()[0]['items'][0]['children'][0]['children'][0];
        $this->assertEquals(['partially_paid', 600, 1], [$line['payment_status'], $line['paid_amount'], count($line['payments'])]);

        $this->deleteJson("{$api}payments/{$rest}", $why)->assertOk();
        $this->assertEquals(['status' => 'partially_paid', 'payment_id' => $part], $expense());
        $this->deleteJson("{$api}payments/{$part}", $why)->assertOk();
        $this->assertEquals(['status' => 'unpaid', 'payment_id' => null], $expense());
        $this->deleteJson("{$api}payments/{$invoice}", $why)->assertOk();
        $this->assertSame('unpaid', $this->sections()[0]['items'][2]['invoices'][0]['payment_status']);

        // Transactions leave them out, unless they are asked for.
        $this->getJson("{$api}transactions")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('totals.0.out', 600);
        $this->getJson("{$api}transactions?status=cancelled")->assertOk()->assertJsonPath('total', 4)->assertJsonPath('data.0.cancel_reason', $why['reason']);

        // With every payment cancelled the work can be deleted. A cancelled number is not used again.
        $this->deleteJson("{$api}payments/{$second}", $why)->assertOk();
        $this->assertSame('PAY-0006', DB::table('payments')->where('id', $pay("project-items/{$lineId}", 1))->value('payment_no'));
        $this->deleteJson("{$api}payments/" . DB::table('payments')->max('id'), $why)->assertOk();
        $this->deleteJson("{$api}project-items/{$lineId}", $why)->assertNoContent();

        $this->signIn(['manage cancelled payments'], Company::create(['name' => 'Other', 'code' => 'BRK-CANCEL']));
        $this->deleteJson("{$api}payments/{$second}", $why)->assertNotFound();
    }

    public function test_only_people_who_may_approve_extra_money_see_it(): void
    {
        $section = $this->sections()[0]['id'];
        $extra = ['project_section_id' => $section, 'amount' => 500, 'reason' => 'Stronger foundation'];
        $this->postJson($this->url('budget-extras'), $extra)->assertCreated();
        $seen = $this->sections()[0];
        $this->assertEquals(500, $seen['extra_amount']);
        $this->assertCount(1, $seen['extras']);

        $this->signIn(['view projects', 'edit projects', 'create construction expenses', 'approve project budgets']);
        $hidden = $this->sections()[0];
        $this->assertNull($hidden['extra_amount']);
        $this->assertSame([], $hidden['extras']);
        $this->assertEquals($seen['limit_amount'], $hidden['limit_amount']);
        $this->postJson($this->url('budget-extras'), $extra)->assertForbidden();
        $this->deleteJson('/api/v1/construction/project-budget-extras/' . $seen['extras'][0]['id'], ['reason' => 'Entered twice by mistake'])->assertForbidden();
    }

    public function test_an_expense_keeps_who_got_the_money_and_a_description(): void
    {
        $this->signIn(['view projects', 'view construction expenses', 'create construction expenses']);
        $other = collect($this->sections())->firstWhere('code', 'other')['id'];
        $this->postJson('/api/v1/construction/construction-expenses', [
            'project_id' => $this->project->id, 'project_section_id' => $other, 'payment_method_id' => $this->method(), 'description' => 'Permit',
            'paid_to' => 'Hodan District office', 'notes' => 'Second building permit', 'amount' => 50, 'expense_date' => '2026-12-27',
        ])->assertCreated()->assertJsonPath('data.paid_to', 'Hodan District office')->assertJsonPath('data.notes', 'Second building permit');
        $this->getJson('/api/v1/construction/construction-expenses?search=Hodan')->assertOk()->assertJsonPath('total', 1);
        $this->getJson($this->url('expenses'))->assertOk()->assertJsonPath('data.categories.0.expenses.0.paid_to', 'Hodan District office')
            ->assertJsonPath('data.categories.0.name', 'Other Expenses');

        // Outside this section an expense still needs its category.
        $this->postJson('/api/v1/construction/construction-expenses', ['project_id' => $this->project->id, 'description' => 'Permit', 'amount' => 50, 'expense_date' => '2026-12-27'])
            ->assertUnprocessable()->assertJsonValidationErrors(['expense_category_id']);
    }

    public function test_work_is_given_to_an_engineer_of_the_project(): void
    {
        $this->project->forceFill(['floors' => 1])->save();
        $floor = $this->sections()[0]['items'][0]['children'][0]['id'];
        $asha = $this->engineer('Asha', 'Nur', '0612222222');
        $outside = DB::table('engineers')->insertGetId(['company_id' => $this->company->id, 'name' => 'Not Here', 'phone' => '1']);
        $this->assertEquals([['engineer_id' => $asha, 'name' => 'Asha Nur', 'phone' => '0612222222']], $this->getJson($this->url('breakdown'))->json('data.engineers'));

        $line = ['engineer_id' => $asha] + $this->worker($floor, 1, 10);
        $this->postJson($this->url('items'), ['engineer_id' => $outside] + $line)->assertStatus(422);
        $id = $this->postJson($this->url('items'), $line)->assertCreated()
            ->assertJsonPath('data.worker_name', 'Asha Nur')->assertJsonPath('data.worker_phone', '0612222222')->json('data.id');

        // Someone who left the project stays on their lines, but gets no new ones.
        DB::table('project_engineers')->where('engineer_id', $asha)->delete();
        $this->patchJson("/api/v1/construction/project-items/{$id}", ['engineer_id' => $asha, 'quantity' => 2])->assertOk()->assertJsonPath('data.worker_name', 'Asha Nur');
        $this->postJson($this->url('items'), $line)->assertStatus(422);
        $this->patchJson("/api/v1/construction/project-items/{$id}", ['engineer_id' => $outside])->assertStatus(422);
    }

    /** Registers an engineer on the project; the same name is registered once. */
    public function test_things_are_rented_per_day_and_paid_in_parts(): void
    {
        $this->signIn(['view projects', 'edit projects', 'pay construction expenses', 'manage cancelled payments', 'view transactions']);
        $rentals = fn () => collect($this->sections()[0]['items'])->firstWhere('code', 'rental');
        $part = $rentals();
        $material = collect($this->sections()[0]['items'])->firstWhere('code', 'material');
        $new = ['type' => 'rental', 'parent_id' => $part['id'], 'name' => 'Concrete mixer', 'days' => 10, 'price_per_day' => 25.5, 'start_date' => '2026-12-28 09:00'];
        $add = fn (array $change) => $this->postJson($this->url('items'), $change + $new);

        foreach (['name' => '', 'days' => 0, 'price_per_day' => 0, 'start_date' => 'soon'] as $field => $wrong) {
            $add([$field => $wrong])->assertUnprocessable()->assertJsonValidationErrors([$field]);
        }
        $add(['days' => 1.5])->assertUnprocessable();
        $add(['parent_id' => $material['id']])->assertUnprocessable();
        // Only rentals go in the Rentals part.
        $this->postJson($this->url('items'), ['type' => 'work', 'name' => 'x', 'parent_id' => $part['id'], 'project_section_id' => $this->sections()[0]['id']])->assertUnprocessable();

        $id = $add([])->assertCreated()->json('data.id');
        $row = $rentals()['children'][0];
        $this->assertEquals([10, 25.5, 255, '2026-12-28', 'unpaid'], [$row['quantity'], $row['unit_price'], $row['planned_total'], $row['start_date'], $row['payment_status']]);
        $this->assertNotNull($row['created_at']);
        $this->assertEquals(255, $this->sections()[0]['used_amount']);
        // It cannot cost more than the section has.
        $add(['price_per_day' => 5000])->assertUnprocessable();

        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-R', 'name' => 'Waafi', 'method_type' => 'mobile', 'is_active' => true]);
        $item = "/api/v1/construction/project-items/{$id}";
        $pay = fn (float $amount, ?string $url = null) => $this->postJson(($url ?? $item) . '/payments', ['amount' => $amount, 'payment_method_id' => $method, 'payment_date' => '2026-12-28 10:00']);
        $pay(300)->assertUnprocessable();
        $pay(5, "/api/v1/construction/project-items/{$part['id']}")->assertNotFound();
        $payment = $pay(100)->assertCreated()->json('data.id');
        $this->assertEquals(['partially_paid', 100], [$rentals()['children'][0]['payment_status'], $rentals()['children'][0]['paid_amount']]);
        $this->getJson('/api/v1/construction/transactions?type=rental')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.details', 'Concrete mixer — Zope');
        $this->getJson('/api/v1/construction/transactions?type=engineer')->assertOk()->assertJsonCount(0, 'data');

        $this->patchJson($item, ['days' => 3])->assertStatus(409);
        $this->patchJson($item, ['days' => 20])->assertOk();
        $this->assertEquals([510, '2026-12-28'], [$rentals()['children'][0]['planned_total'], $rentals()['children'][0]['start_date']]);
        $reason = ['reason' => 'Entered for the wrong rented item'];
        $this->deleteJson($item, $reason)->assertStatus(409);
        $this->deleteJson("/api/v1/construction/payments/{$payment}", $reason)->assertOk();
        $this->assertSame('unpaid', $rentals()['children'][0]['payment_status']);
        $this->assertEquals(510, \App\Support\ProjectBudget::work($this->project->id)['rentals']);
        $this->deleteJson($item, $reason)->assertNoContent();
        $this->assertSame([], $rentals()['children']);
    }

    public function test_parts_are_shown_by_their_order_number(): void
    {
        $names = fn () => array_column($this->sections()[0]['items'], 'name');
        $section = $this->sections()[0];
        $add = fn (array $data) => $this->postJson($this->url('items'), $data + ['project_section_id' => $section['id']]);

        $add(['name' => 'Columns'])->assertCreated();
        $this->assertSame(['Faryamo', 'Feyrole', 'Columns', 'Material', 'Rentals'], $names());
        $add(['name' => 'Digging', 'order_no' => 0])->assertUnprocessable();
        $digging = $add(['name' => 'Digging', 'order_no' => 1])->assertCreated()->json('data.id');
        $this->assertSame(['Digging', 'Faryamo', 'Feyrole', 'Columns', 'Material', 'Rentals'], $names());

        $this->patchJson("/api/v1/construction/project-items/{$digging}", ['name' => 'Deep digging', 'order_no' => 3])->assertOk();
        $this->assertSame(['Faryamo', 'Feyrole', 'Deep digging', 'Columns', 'Material', 'Rentals'], $names());
        // The parts every project has can move too, but keep their name.
        $material = collect($section['items'])->firstWhere('code', 'material')['id'];
        $this->patchJson("/api/v1/construction/project-items/{$material}", ['order_no' => 99])->assertOk();
        $this->assertSame('Material', $names()[5]);
        $this->patchJson("/api/v1/construction/project-items/{$material}", ['order_no' => 1, 'name' => 'Stuff'])->assertUnprocessable();
        $this->assertSame('Material', $names()[5]);
    }

    public function test_a_project_is_completed_only_when_every_floor_is_assigned_and_done(): void
    {
        $this->signIn(['view projects', 'edit projects', 'manage project status']);
        DB::table('projects')->where('id', $this->project->id)->update(['status' => 'active', 'floors' => 1, 'building_type' => 'Dabaq', 'contract_amount' => 1000000]);
        $complete = fn () => $this->postJson($this->url('status'), ['status' => 'completed']);

        $complete()->assertStatus(409);
        $open = $this->getJson($this->url('open-work'))->assertOk()->json('data');
        $this->assertSame(['section' => 'Structural', 'part' => 'Faryamo', 'not_assigned' => 1, 'not_done' => 0], $open[0]);
        $this->assertNotContains('Material', array_column($open, 'part'));

        $floors = DB::table('project_items')->whereNotNull('floor_no')->pluck('id');
        $this->assertCount(count($open), $floors);
        // A floor marked as done before it had an engineer does not count.
        DB::table('project_items')->whereIn('id', $floors)->update(['progress' => 100]);
        $complete()->assertStatus(409);
        foreach ($floors as $id) {
            $this->postJson($this->url('items'), ['project_section_id' => DB::table('project_items')->where('id', $id)->value('project_section_id')] + $this->worker($id, 10, 5))->assertCreated();
        }
        $this->assertSame([0, 1], array_values(array_intersect_key($this->getJson($this->url('open-work'))->json('data.0'), ['not_assigned' => 1, 'not_done' => 1])));
        foreach ($floors as $id) {
            $complete()->assertStatus(409);
            $this->patchJson("/api/v1/construction/project-items/{$id}", ['progress' => 100])->assertOk();
        }
        $this->getJson($this->url('open-work'))->assertOk()->assertJsonCount(0, 'data');
        $complete()->assertOk()->assertJsonPath('data.status', 'completed');

        // A completed project gets no new or reopened work, until it is active again.
        $part = ['project_section_id' => DB::table('project_sections')->where('project_id', $this->project->id)->where('code', 'finishing')->value('id'), 'type' => 'work', 'name' => 'Garden'];
        $this->patchJson("/api/v1/construction/project-items/{$floors[0]}", ['progress' => 50])->assertStatus(409);
        $this->postJson($this->url('items'), $part)->assertStatus(409);
        $this->patchJson("/api/v1/construction/projects/{$this->project->id}", ['floors' => 2])->assertStatus(409);
        $this->postJson($this->url('contract-additions'), ['floors_added' => 1, 'amount' => 100, 'addition_date' => '2026-12-01'])->assertStatus(409);
        $this->assertSame(100, (int) DB::table('project_items')->where('id', $floors[0])->value('progress'));
        $this->assertSame(1, (int) DB::table('projects')->where('id', $this->project->id)->value('floors'));
        $this->patchJson("/api/v1/construction/project-items/{$floors[0]}", ['notes' => 'Checked'])->assertOk();

        $this->postJson($this->url('status'), ['status' => 'active'])->assertOk()->assertJsonPath('data.actual_end_date', null);
        $this->postJson($this->url('items'), $part)->assertCreated();
        $complete()->assertStatus(409);
    }

    private function engineer(string $first, string $last, string $phone = '0615000000'): int
    {
        $name = trim("{$first} {$last}");
        $id = DB::table('engineers')->where('name', $name)->value('id') ?? DB::table('engineers')->insertGetId(['company_id' => $this->company->id, 'name' => $name, 'phone' => $phone]);
        DB::table('project_engineers')->insertOrIgnore(['project_id' => $this->project->id, 'engineer_id' => $id, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function worker(int $floorId, float $quantity, float $price): array
    {
        return ['type' => 'labour', 'parent_id' => $floorId, 'engineer_id' => $this->engineer('Cali', ''), 'quantity' => $quantity, 'unit_price' => $price];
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

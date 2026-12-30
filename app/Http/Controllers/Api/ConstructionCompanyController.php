<?php

namespace App\Http\Controllers\Api;

use App\Models\Company;
use App\Traits\ApiResponseTrait;
use Illuminate\Routing\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ConstructionCompanyController extends Controller
{
    use ApiResponseTrait;

    public function show(Request $request)
    {
        abort_unless($request->user()?->can('view company profile'), 403, \App\Support\Permissions::needed('view company profile'));
        $company = Company::query()->findOrFail((int) $request->user()->company_id);

        return $this->successResponse($company);
    }

    public function update(Request $request)
    {
        abort_unless($request->user()?->can('edit company profile'), 403, \App\Support\Permissions::needed('edit company profile'));
        $data = $request->validate([
            'name' => ['required', 'string', 'max:180'],
            'registration_no' => ['nullable', 'string', 'max:100'],
            'email' => ['nullable', 'email', 'max:180'],
            'phone' => ['nullable', 'string', 'max:40', 'phone'],
            'address' => ['nullable', 'string', 'max:255'],
            'currency_code' => ['required', 'string', 'size:3'],
        ]);
        $companyId = (int) $request->user()->company_id;

        $company = DB::transaction(function () use ($companyId, $data, $request) {
            $company = Company::query()->lockForUpdate()->findOrFail($companyId);
            $old = $company->getAttributes();
            $company->fill($data)->save();
            DB::table('audit_logs')->insert([
                'company_id' => $companyId,
                'user_id' => $request->user()->id,
                'event' => 'updated',
                'auditable_type' => 'companies',
                'auditable_id' => $companyId,
                'old_values' => json_encode($old, JSON_THROW_ON_ERROR),
                'new_values' => json_encode($data, JSON_THROW_ON_ERROR),
                'ip_address' => $request->ip(),
                'request_id' => $request->header('X-Request-Id'),
                'created_at' => now(),
            ]);

            return $company->refresh();
        });

        return $this->successResponse($company, 'Company profile updated.');
    }
}

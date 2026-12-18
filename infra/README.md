# ShaadiSync Infrastructure (AWS SAM)

Deployment guide for the ShaadiSync backend defined in [template.yaml](./template.yaml):
- **API Gateway HTTP API** (`ShaadiSyncHttpApi`) with CORS enabled for all origins (`*`)
- **AWS Lambda** (`ShaadiSyncApiFunction`) packaged as a Python 3.12 container image (`backend/Dockerfile`) with `ortools` and `boto3` (2048 MB memory, 30s timeout)
- **DynamoDB Table** (`ShaadiSyncPlans`) with partition key `weddingId` (`S`), sort key `version` (`N`), and `PAY_PER_REQUEST` billing

---

## 1. Prerequisites

Ensure the following are installed and configured before building or deploying:

1. **AWS CLI** (`aws --version`) configured with credentials (`aws configure` or `aws sso login`) having permissions for CloudFormation, IAM, Lambda, API Gateway, DynamoDB, ECR, and S3.
2. **AWS SAM CLI** (`sam --version`, v1.100+ recommended for Python 3.12 container builds).
3. **Docker** running locally (`docker info`) — required by `sam build` to build the container image from `backend/Dockerfile`.
4. **Monorepo files present**: `backend/Dockerfile` copies `backend/`, `solver/`, and `data/demo_wedding.json` from the repo root build context (`DockerContext: ..`). Ensure `data/demo_wedding.json` exists before running `sam build`.

---

## 2. Build (`sam build`)

From the `infra/` directory (note: `template.yaml` sets `DockerContext: ..` so Docker builds from the monorepo root):

```bash
cd infra
sam build
```

This builds the `ShaadiSyncApiFunction` container image using [backend/Dockerfile](../backend/Dockerfile) on `public.ecr.aws/lambda/python:3.12`.

> **Note for Apple Silicon / ARM hosts:** `template.yaml` targets `x86_64` (`Architectures: [x86_64]`) for `ortools` wheel compatibility. Docker Desktop builds `linux/amd64` automatically via emulation.

---

## 3. Deploy (`sam deploy --guided`)

Deploy the stack interactively for the first time:

```bash
sam deploy --guided
```

Recommended answers for the interactive prompts:

- **Stack Name**: `shaadisync`
- **AWS Region**: e.g. `us-east-1`
- **Confirm changes before deploy**: `Y`
- **Allow SAM CLI IAM role creation**: `Y` (creates the Lambda execution role with `DynamoDBCrudPolicy` for `ShaadiSyncPlans`)
- **Disable rollback**: `N`
- **ShaadiSyncApiFunction has no authentication. Is this okay?**: `Y` (public HTTP API consumed by the frontend)
- **Save arguments to configuration file**: `Y` (saves `samconfig.toml` so future deploys only need `sam deploy`)
- **Create managed ECR repositories**: `Y` (when prompted so SAM pushes the Lambda container image)

If prompted for an ECR image repository manually, you can also pass `--resolve-image-repos`:

```bash
sam deploy --guided --resolve-image-repos
```

---

## 4. Find the API URL

`sam deploy --guided` prints the CloudFormation `Outputs` at the end of the deployment. Look for `ApiEndpoint` (for example, `https://abc123def4.execute-api.us-east-1.amazonaws.com`).

To fetch it anytime with the AWS CLI (replace `shaadisync` if you chose a different stack name):

```bash
export API_URL=$(aws cloudformation describe-stacks \
  --stack-name shaadisync \
  --query "Stacks[0].Outputs[?OutputKey=='ApiEndpoint'].OutputValue" \
  --output text)
echo "$API_URL"
```

Verify all deployed routes against `$API_URL` using the smoke test script:

```bash
chmod +x test_api.sh
./test_api.sh
```

---

## 5. Cleanup

Delete the CloudFormation stack (HTTP API, Lambda function, IAM role, and `ShaadiSyncPlans` DynamoDB table) plus SAM-managed artifacts:

```bash
sam delete --stack-name shaadisync
```

Confirm the prompts to delete the stack and associated SAM ECR/S3 resources. For non-interactive deletion:

```bash
sam delete --stack-name shaadisync --no-prompts
```

---

## 6. Estimated Demo Cost, Billing Alarm & Post-Hackathon Teardown

### Estimated Cost for the Demo
All compute and API components in this stack are **serverless and pay-per-use** (no always-on servers or provisioned database capacity):
- **API Gateway HTTP API, AWS Lambda (`2048 MB`), Step Functions Express, and DynamoDB (`PAY_PER_REQUEST`)** incur zero compute/request charges when idle; light hackathon demo traffic typically remains minimal or within applicable AWS Free Tier allowances (verify current regional rates and free-tier eligibility in the [AWS Pricing Calculator](https://calculator.aws/)).
- **ECR container image storage & CloudWatch Logs** are the primary small ongoing storage drivers if the stack stays deployed (the Python 3.12 + `ortools` image is stored in ECR and the Express state machine writes to `ShaadiSyncStateMachineLogGroup`).

### Setting a Billing Alarm
Enable billing alerts once in your AWS account, then create an alarm in **`us-east-1`** (AWS stores all consolidated billing metrics exclusively in `us-east-1`):

1. Open **AWS Billing and Cost Management** -> **Billing preferences** -> **Alert preferences** -> check **Receive CloudWatch Billing Alerts** and save (metrics appear after ~15 minutes).
2. Switch the AWS Console region to **US East (N. Virginia) (`us-east-1`)**, open **CloudWatch** -> **Alarms** -> **Create alarm** -> **Select metric** -> **Billing** -> **Total Estimated Charge** -> `EstimatedCharges` (`USD`).
3. Set **Statistic** to `Maximum`, **Period** to `6 hours`, **Threshold** to `Greater/Equal` your chosen USD limit (for example, `5` USD), and attach an **SNS email topic** to notify your team.
4. *(Optional)* Create an **AWS Budget** under **Billing and Cost Management** -> **Budgets** -> **Cost budget** for alerts on both actual and forecasted monthly spend.

### Deleting the Stack After the Hackathon
To stop all ongoing ECR, DynamoDB, and CloudWatch charges once the hackathon ends, delete the SAM stack and confirm removal of the SAM-managed ECR repository and S3 deployment artifacts:

```bash
sam delete --stack-name shaadisync
```

Verify in the AWS Console (or CLI) that the CloudFormation stack, ECR repository, and any remaining CloudWatch log groups (such as `/aws/vendedlogs/states/shaadisync-solve-workflow`) are deleted so no storage charges remain.

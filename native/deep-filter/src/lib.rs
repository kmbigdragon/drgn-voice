//! DeepFilterNet, a neural network that removes noise from speech, for an
//! AudioWorklet. One instance handles one microphone.

use std::ptr::addr_of_mut;

use df::tract::{DfParams, DfTract, RuntimeParams};
use ndarray::{ArrayView2, ArrayViewMut2};

// The network library can run random layers; this model has none, and there is
// no source of random numbers here.
fn no_random(_: &mut [u8]) -> Result<(), getrandom::Error> {
    Err(getrandom::Error::UNSUPPORTED)
}
getrandom::register_custom_getrandom!(no_random);

/// 10 ms at 48 kHz, fixed by the model.
const FRAME: usize = 480;

/// How far the output is behind the input, in frames.
const LAG: usize = 3;

/// The library returns silence for silence (up to a power of 1e-7) without
/// taking it in, so what was said last would only come out when somebody
/// speaks again. A tone at this level, too high to hear, moves it along.
const NUDGE: f32 = 4e-4;

struct Filter {
    network: DfTract,
    /// Silent frames in a row.
    silent: usize,
    input: [f32; FRAME],
    output: [f32; FRAME],
}

static mut FILTER: Option<Filter> = None;

/// Memory for the model file, which is written there and handed to df_init.
#[no_mangle]
pub extern "C" fn df_alloc(size: usize) -> *mut u8 {
    Box::leak(vec![0u8; size].into_boxed_slice()).as_mut_ptr()
}

/// Prepares the network from a model file (.tar.gz) in memory. Takes a while.
/// Returns where samples go in, or null when the model cannot be used.
///
/// # Safety
/// `model` comes from df_alloc and holds `size` bytes. To be called once.
#[no_mangle]
pub unsafe extern "C" fn df_init(model: *const u8, size: usize) -> *mut f32 {
    let model = std::slice::from_raw_parts(model, size);
    let network = DfParams::from_bytes(model).and_then(|params| DfTract::new(params, &RuntimeParams::default_with_ch(1)));
    let filter = match network {
        Ok(network) if network.hop_size == FRAME => (*addr_of_mut!(FILTER)).insert(Filter {
            network,
            silent: LAG,
            input: [0.0; FRAME],
            output: [0.0; FRAME],
        }),
        _ => return std::ptr::null_mut(),
    };
    filter.input.as_mut_ptr()
}

/// Filters the 480 samples (-1 to 1) in the input. Returns where the result
/// is; it lags behind by 30 ms. Null when something went wrong.
///
/// # Safety
/// Only after df_init succeeded.
#[no_mangle]
pub unsafe extern "C" fn df_process() -> *const f32 {
    let Some(filter) = (*addr_of_mut!(FILTER)).as_mut() else { return std::ptr::null() };
    let power = filter.input.iter().map(|x| x * x).sum::<f32>() / FRAME as f32;
    if power > 1e-7 {
        filter.silent = 0;
    } else if filter.silent < LAG {
        filter.silent += 1;
        for (i, x) in filter.input.iter_mut().enumerate() {
            *x = if i % 2 == 0 { NUDGE } else { -NUDGE };
        }
    }
    let input = ArrayView2::from_shape_ptr((1, FRAME), filter.input.as_ptr());
    let output = ArrayViewMut2::from_shape_ptr((1, FRAME), filter.output.as_mut_ptr());
    match filter.network.process(input, output) {
        Ok(_) => filter.output.as_ptr(),
        Err(_) => std::ptr::null(),
    }
}
